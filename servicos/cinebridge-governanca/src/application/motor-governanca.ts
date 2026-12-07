import type { ParametrosRegras } from '../config.js';
import type { ConfiguracaoDinamica } from '../contratos/configuracao-dinamica.js';
import {
  ESTADO_INICIAL,
  aplicarAlteracao,
  chaveAcao,
  definirValoresIniciais,
  registrarAcao,
  type EstadoGovernanca,
} from '../domain/estado-governanca.js';
import { decidirCache } from '../domain/regras/cache.js';
import { REGRAS, valido, type Decisao, type DecisaoAgir } from '../domain/regras/decisao.js';
import { decidirEscala } from '../domain/regras/escala.js';
import { decidirLatencia } from '../domain/regras/latencia.js';
import {
  ALVO_LOGS,
  ALVO_TRACES,
  VOLUME_JAEGER,
  VOLUME_LOKI,
  decidirCompactacaoTraces,
  decidirRotacaoLogs,
  periodoExclusaoLogs,
} from '../domain/regras/volumes.js';
import {
  AMOSTRAGEM_API,
  MAXIMO_CACHE_API,
  REVISAO_MINIMA_API,
  TTL_CACHE_API,
  acertosCache,
  amostrasCpu,
  amostrasLatencia,
  consultasCache,
  crescimentoVolume,
  maximoCpu,
  minimoCpu,
  minimoLatencia,
} from './consultas-promql.js';
import type { AjusteAmostragem } from './ports/ajuste-amostragem.js';
import type { ConsultaMetricas } from './ports/consulta-metricas.js';
import type { LoggerGovernanca } from './ports/logger-governanca.js';
import type { MedidoresGovernanca } from './ports/medidores-governanca.js';
import type { OrquestradorReplicas, ReplicaServico } from './ports/orquestrador-replicas.js';
import type { PublicadorConfiguracao } from './ports/publicador-configuracao.js';
import type { RastreadorAcoes } from './ports/rastreador-acoes.js';
import type { RegistroAuditoria } from './ports/registro-auditoria.js';
import type { RepositorioEstado } from './ports/repositorio-estado.js';
import type { RotacaoLogs } from './ports/rotacao-logs.js';

export const REGRA_REPUBLICACAO = 'republicacao';
export const TAMANHO_MAXIMO_MOTIVO = 500;
export const PREFIXO_ATRIBUTO = 'cinebridge.governanca';

export interface DependenciasMotor {
  readonly consulta: ConsultaMetricas;
  readonly publicador: PublicadorConfiguracao;
  readonly orquestrador: OrquestradorReplicas;
  readonly rotacaoLogs: RotacaoLogs;
  readonly auditoria: RegistroAuditoria;
  readonly repositorio: RepositorioEstado;
  readonly medidores: MedidoresGovernanca;
  readonly rastreador: RastreadorAcoes;
  readonly amostragem: AjusteAmostragem;
  readonly logger: LoggerGovernanca;
  readonly relogio?: () => Date;
}

type Efeito = () => Promise<Readonly<Record<string, unknown>>>;

export function retratoConfiguracao(
  estado: EstadoGovernanca,
  regra: string,
  motivo: string,
): ConfiguracaoDinamica {
  return {
    revisao: estado.revisao,
    estrategiaPrincipal: estado.estrategiaPrincipal,
    cache: { ttlMs: estado.cache.ttlMs, maximo: estado.cache.maximo },
    rastreamento: { amostragem: estado.rastreamento.amostragem },
    regra,
    motivo: motivo.slice(0, TAMANHO_MAXIMO_MOTIVO),
  };
}

function dentro(valor: number | undefined, minimo: number, maximo: number): number | undefined {
  return valido(valor) && valor >= minimo && valor <= maximo ? valor : undefined;
}

export class MotorGovernanca {
  private estadoAtual: EstadoGovernanca = ESTADO_INICIAL;
  private readonly relogio: () => Date;

  constructor(
    private readonly dependencias: DependenciasMotor,
    private readonly parametros: ParametrosRegras,
  ) {
    this.relogio = dependencias.relogio ?? (() => new Date());
  }

  get estado(): EstadoGovernanca {
    return this.estadoAtual;
  }

  async carregar(): Promise<void> {
    const { repositorio, medidores, amostragem, logger } = this.dependencias;
    try {
      const salvo = await repositorio.carregar();
      if (salvo !== undefined) {
        this.estadoAtual = salvo;
        logger.info({ revisao: salvo.revisao }, 'Estado desejado da governança carregado');
      }
    } catch (erro) {
      logger.error(
        { err: erro },
        'Estado salvo da governança ilegível; usando os valores iniciais',
      );
    }
    medidores.definirRevisao(this.estadoAtual.revisao);
    if (this.estadoAtual.revisao > 0) {
      amostragem.definirRazao(this.estadoAtual.rastreamento.amostragem);
    }
  }

  async publicarNaSubida(): Promise<void> {
    if (this.estadoAtual.revisao === 0) {
      return;
    }
    try {
      await this.republicar('Publicação do estado desejado na subida da governança');
    } catch (erro) {
      this.dependencias.logger.warn(
        { err: erro, revisao: this.estadoAtual.revisao },
        'Não foi possível publicar o estado desejado na subida; nova tentativa nos próximos ciclos',
      );
    }
  }

  async adotarReplicas(): Promise<void> {
    const { orquestrador, logger } = this.dependencias;
    try {
      const replicas = await orquestrador.adotar();
      this.atualizarReplicas(replicas);
      if (replicas.length > 0) {
        logger.info(
          { replicas: replicas.map((replica) => replica.nome) },
          'Réplicas existentes adotadas pela governança',
        );
      }
    } catch (erro) {
      this.atualizarReplicas([]);
      logger.warn({ err: erro }, 'Não foi possível adotar as réplicas existentes');
    }
  }

  async encerrarReplicas(): Promise<void> {
    const { orquestrador, logger } = this.dependencias;
    const removidas = await orquestrador.encerrarTodas();
    this.atualizarReplicas([]);
    if (removidas.length > 0) {
      logger.info({ replicas: removidas }, 'Réplicas removidas no encerramento da governança');
    }
  }

  async executarCiclo(): Promise<void> {
    const { logger } = this.dependencias;
    try {
      await this.republicarSeAtrasado();
    } catch (erro) {
      logger.warn({ err: erro }, 'Falha ao republicar o estado desejado');
    }
    try {
      await this.atualizarValoresIniciais();
    } catch (erro) {
      logger.warn({ err: erro }, 'Falha ao ler a configuração atual do cinebridge-api');
    }
    await this.avaliar(REGRAS.LATENCIA, () => this.avaliarLatencia());
    await this.avaliar(REGRAS.CACHE, () => this.avaliarCache());
    await this.avaliarEscala();
    await this.avaliar(REGRAS.VOLUMES, () => this.avaliarLogs());
    await this.avaliar(REGRAS.VOLUMES, () => this.avaliarTraces());
  }

  private async avaliar(regra: string, avaliacao: () => Promise<void>): Promise<void> {
    try {
      await avaliacao();
    } catch (erro) {
      this.dependencias.medidores.contarAvaliacao(regra, 'erro');
      this.dependencias.logger.error({ err: erro, regra }, `Falha ao avaliar a regra ${regra}`);
    }
  }

  private async republicarSeAtrasado(): Promise<void> {
    const revisao = this.estadoAtual.revisao;
    if (revisao === 0) {
      return;
    }
    const minima = await this.valorUnico(REVISAO_MINIMA_API);
    if (!valido(minima) || minima >= revisao) {
      return;
    }
    this.dependencias.logger.info(
      { revisao, revisaoMinimaApi: minima },
      'Processo do cinebridge-api atrasado; republicando o estado desejado',
    );
    await this.republicar(
      `Republicação da revisão ${revisao}: processo do cinebridge-api na revisão ${minima}`,
    );
  }

  private async republicar(motivo: string): Promise<void> {
    await this.dependencias.publicador.publicar(
      retratoConfiguracao(this.estadoAtual, REGRA_REPUBLICACAO, motivo),
    );
  }

  private async atualizarValoresIniciais(): Promise<void> {
    if (this.estadoAtual.revisao > 0) {
      return;
    }
    const [ttlS, maximo, amostragem] = await Promise.all([
      this.valorUnico(TTL_CACHE_API),
      this.valorUnico(MAXIMO_CACHE_API),
      this.valorUnico(AMOSTRAGEM_API),
    ]);
    const ttlMs = valido(ttlS) ? Math.round(ttlS * 1000) : undefined;
    this.estadoAtual = definirValoresIniciais(this.estadoAtual, {
      ttlMs: dentro(ttlMs, 1_000, 86_400_000),
      maximo: dentro(valido(maximo) ? Math.round(maximo) : undefined, 1, 100_000),
      amostragem: dentro(amostragem, 0, 1),
    });
  }

  private async avaliarLatencia(): Promise<void> {
    const parametros = this.parametros.latencia;
    const [minimo, amostras] = await Promise.all([
      this.valorUnico(minimoLatencia(parametros)),
      this.valorUnico(amostrasLatencia(parametros)),
    ]);
    const decisao = decidirLatencia({ minimo, amostras }, this.estadoAtual, parametros);
    await this.tratar(REGRAS.LATENCIA, chaveAcao(REGRAS.LATENCIA), decisao);
  }

  private async avaliarCache(): Promise<void> {
    const parametros = this.parametros.cache;
    const [acertos, consultas] = await Promise.all([
      this.valorUnico(acertosCache(parametros.janela)),
      this.valorUnico(consultasCache(parametros.janela)),
    ]);
    const decisao = decidirCache(
      { acertos, consultas },
      this.estadoAtual,
      parametros,
      this.relogio(),
    );
    await this.tratar(REGRAS.CACHE, chaveAcao(REGRAS.CACHE), decisao);
  }

  private async avaliarEscala(): Promise<void> {
    const parametros = this.parametros.escala;
    const { servicos, passo } = parametros;
    let medicoes: [
      Map<string, number>,
      Map<string, number>,
      Map<string, number>,
      Map<string, number>,
      ReplicaServico[],
    ];
    try {
      medicoes = await Promise.all([
        this.valoresPorServico(minimoCpu(servicos, parametros.cpuAltaJanela, passo)),
        this.valoresPorServico(amostrasCpu(servicos, parametros.cpuAltaJanela, passo)),
        this.valoresPorServico(maximoCpu(servicos, parametros.cpuBaixaJanela, passo)),
        this.valoresPorServico(amostrasCpu(servicos, parametros.cpuBaixaJanela, passo)),
        this.dependencias.orquestrador.listar(),
      ]);
    } catch (erro) {
      this.dependencias.medidores.contarAvaliacao(REGRAS.ESCALA, 'erro');
      this.dependencias.logger.error(
        { err: erro, regra: REGRAS.ESCALA },
        `Falha ao avaliar a regra ${REGRAS.ESCALA}`,
      );
      return;
    }
    const [minimoAlta, amostrasAlta, maximoBaixa, amostrasBaixa, replicas] = medicoes;
    this.atualizarReplicas(replicas);
    for (const servico of servicos) {
      const ativas = replicas.filter((replica) => replica.ativa && replica.servico === servico);
      await this.avaliar(REGRAS.ESCALA, async () => {
        const decisao = decidirEscala(
          servico,
          {
            minimoAlta: minimoAlta.get(servico),
            amostrasAlta: amostrasAlta.get(servico),
            maximoBaixa: maximoBaixa.get(servico),
            amostrasBaixa: amostrasBaixa.get(servico),
            replicas: ativas.length,
          },
          this.estadoAtual,
          parametros,
          this.relogio(),
        );
        await this.tratar(
          REGRAS.ESCALA,
          chaveAcao(REGRAS.ESCALA, servico),
          decisao,
          decisao.tipo === 'agir' && decisao.acao === 'criar-replica'
            ? () => this.criarReplica(servico, ativas.length)
            : () => this.removerReplicas(servico),
        );
      });
    }
  }

  private async criarReplica(
    servico: string,
    ativas: number,
  ): Promise<Readonly<Record<string, unknown>>> {
    const replica = await this.dependencias.orquestrador.criar(servico);
    this.dependencias.medidores.definirReplicas(servico, ativas + 1);
    return { replica: replica.nome };
  }

  private async removerReplicas(servico: string): Promise<Readonly<Record<string, unknown>>> {
    const removidas = await this.dependencias.orquestrador.removerTodas(servico);
    this.dependencias.medidores.definirReplicas(servico, 0);
    return { removidas };
  }

  private async avaliarLogs(): Promise<void> {
    const parametros = this.parametros.volumes;
    const crescimento = await this.valorUnico(crescimentoVolume(VOLUME_LOKI, parametros.janela));
    const agora = this.relogio();
    const decisao = decidirRotacaoLogs(crescimento, this.estadoAtual, parametros, agora);
    await this.tratar(REGRAS.VOLUMES, chaveAcao(REGRAS.VOLUMES, ALVO_LOGS), decisao, async () => {
      const periodo = periodoExclusaoLogs(agora, parametros.logsReter);
      await this.dependencias.rotacaoLogs.solicitarExclusao({
        seletor: parametros.logsSeletor,
        inicio: periodo.inicio,
        fim: periodo.fim,
      });
      return {};
    });
  }

  private async avaliarTraces(): Promise<void> {
    const parametros = this.parametros.volumes;
    const crescimento = await this.valorUnico(crescimentoVolume(VOLUME_JAEGER, parametros.janela));
    const decisao = decidirCompactacaoTraces(
      crescimento,
      this.estadoAtual,
      parametros,
      this.relogio(),
    );
    await this.tratar(REGRAS.VOLUMES, chaveAcao(REGRAS.VOLUMES, ALVO_TRACES), decisao);
  }

  private async tratar(
    regra: string,
    chave: string,
    decisao: Decisao,
    efeito?: Efeito,
  ): Promise<void> {
    const { medidores, logger } = this.dependencias;
    if (decisao.tipo === 'ignorar') {
      medidores.contarAvaliacao(regra, decisao.resultado);
      const dados = { regra, resultado: decisao.resultado };
      if (decisao.relevante) {
        logger.info(dados, decisao.motivo);
      } else {
        logger.debug(dados, decisao.motivo);
      }
      return;
    }
    await this.executarAcao(regra, chave, decisao, efeito);
    medidores.contarAvaliacao(regra, 'acionada');
  }

  private async executarAcao(
    regra: string,
    chave: string,
    decisao: DecisaoAgir,
    efeito?: Efeito,
  ): Promise<void> {
    const { publicador, repositorio, auditoria, medidores, rastreador, amostragem, logger } =
      this.dependencias;
    const atributos = {
      [`${PREFIXO_ATRIBUTO}.regra`]: regra,
      [`${PREFIXO_ATRIBUTO}.acao`]: decisao.acao,
      ...Object.fromEntries(
        Object.entries(decisao.medicao).map(([nome, valor]) => [
          `${PREFIXO_ATRIBUTO}.medicao.${nome}`,
          valor,
        ]),
      ),
    };
    await rastreador.executar(`governanca ${regra}`, atributos, async (traceId) => {
      const agora = this.relogio();
      let novo = this.estadoAtual;
      let depois = decisao.depois;
      if (decisao.alteracao === undefined) {
        if (efeito !== undefined) {
          depois = { ...depois, ...(await efeito()) };
        }
      } else {
        novo = aplicarAlteracao(novo, decisao.alteracao);
        await publicador.publicar(retratoConfiguracao(novo, regra, decisao.motivo));
        if (decisao.alteracao.rastreamento !== undefined) {
          amostragem.definirRazao(decisao.alteracao.rastreamento.amostragem);
        }
      }
      novo = registrarAcao(novo, chave, agora);
      this.estadoAtual = novo;
      medidores.definirRevisao(novo.revisao);
      await repositorio.salvar(novo);
      await auditoria.registrar({
        timestamp: agora.toISOString(),
        regra,
        acao: decisao.acao,
        motivo: decisao.motivo,
        medicao: decisao.medicao,
        antes: decisao.antes,
        depois,
        revisao: novo.revisao,
        ...(traceId === undefined ? {} : { traceId }),
      });
      medidores.contarAcao(regra, decisao.acao);
      logger.info(
        {
          auditoria: true,
          regra,
          acao: decisao.acao,
          motivo: decisao.motivo,
          antes: decisao.antes,
          depois,
          revisao: novo.revisao,
        },
        decisao.descricao,
      );
    });
  }

  private atualizarReplicas(replicas: readonly ReplicaServico[]): void {
    for (const servico of this.parametros.escala.servicos) {
      this.dependencias.medidores.definirReplicas(
        servico,
        replicas.filter((replica) => replica.ativa && replica.servico === servico).length,
      );
    }
  }

  private async valorUnico(promql: string): Promise<number | undefined> {
    const amostras = await this.dependencias.consulta.consultar(promql);
    return amostras[0]?.valor;
  }

  private async valoresPorServico(promql: string): Promise<Map<string, number>> {
    const amostras = await this.dependencias.consulta.consultar(promql);
    const valores = new Map<string, number>();
    for (const amostra of amostras) {
      const servico = amostra.rotulos.servico;
      if (servico !== undefined) {
        valores.set(servico, amostra.valor);
      }
    }
    return valores;
  }
}
