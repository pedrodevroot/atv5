import type { Logger as Pino } from 'pino';
import type { DataSource } from 'typeorm';
import { FabricaAnimacao } from './application/familias/animacao/fabrica-animacao.js';
import { FabricaDocumentario } from './application/familias/documentario/fabrica-documentario.js';
import type { DependenciasFabrica } from './application/familias/fabrica-projeto.js';
import { FabricaFiccao } from './application/familias/ficcao/fabrica-ficcao.js';
import { FabricaPublicitario } from './application/familias/publicitario/fabrica-publicitario.js';
import { RegistroFabricas } from './application/familias/registro-fabricas.js';
import { AtualizadorComposicao } from './application/observers/atualizador-composicao.js';
import { AuditoriaRecomendacao } from './application/observers/auditoria-recomendacao.js';
import {
  EncaminhadorEventosProjeto,
  type OpcoesEncaminhador,
} from './application/observers/encaminhador-eventos-projeto.js';
import { ColetorMetricasNegocio } from './application/observers/coletor-metricas-negocio.js';
import { NotificadorEmail } from './application/observers/notificador-email.js';
import { NotificadorInterno } from './application/observers/notificador-interno.js';
import { PublicadorIntegracao } from './application/observers/publicador-integracao.js';
import type { CadastroInterno } from './application/ports/adaptador-profissional.js';
import type {
  CaixaMensagens,
  PublicadorExterno,
  RegistroAuditoria,
  ServicoEmail,
} from './application/ports/canais-saida.js';
import type { ControleAmostragem } from './application/ports/controle-amostragem.js';
import type { Logger } from './application/ports/logger.js';
import type { Observador, Sujeito } from './application/ports/observador.js';
import type { PublicadorAtualizacoesProjeto } from './application/ports/publicador-atualizacoes-projeto.js';
import { CatalogoModelos } from './application/prototipos/catalogo-modelos.js';
import { criarModelosPadrao } from './application/prototipos/modelos-padrao.js';
import { SistemaRecomendacao } from './application/sistema-recomendacao.js';
import { CacheRecomendacoes } from './application/strategies/decoradores/cache-decorator.js';
import { MontadorDecoradores } from './application/strategies/decoradores/montador-decoradores.js';
import { FiltragemColaborativa } from './application/strategies/filtragem-colaborativa.js';
import {
  resolverParametros,
  type ParametrosRecomendacao,
} from './application/strategies/parametros-recomendacao.js';
import { RegistroEstrategias } from './application/strategies/registro-estrategias.js';
import { RegrasOrcamento } from './application/strategies/regras-orcamento.js';
import { SimilaridadeCosseno } from './application/strategies/similaridade-cosseno.js';
import { relogioDoSistema, type Relogio } from './application/ports/relogio.js';
import { AplicarConfiguracaoDinamica } from './application/use-cases/aplicar-configuracao-dinamica.js';
import { ORIGEM_EXPIRACAO } from './application/use-cases/casos-equipe.js';
import { criarCasosDeUso } from './application/use-cases/casos-de-uso.js';
import { ConsultarSaude } from './application/use-cases/consultar-saude.js';
import type { DependenciasApi } from './app.js';
import type { Config } from './config/config.js';
import {
  ehRespostaProfissionais,
  type RespostaProfissionais,
} from './contratos/consulta-profissionais.js';
import { ESTRATEGIA_DO_TIPO } from './contratos/configuracao-dinamica.js';
import { FILAS, PREFIXO_FILA_RESPOSTA } from './contratos/mensageria.js';
import {
  criarAdaptadorArmazenamento,
  criarAdaptadorPagamento,
  criarAdaptadorProfissional,
} from './infrastructure/adaptadores/criar-adaptadores.js';
import { FonteCadastroAdaptada } from './infrastructure/adaptadores/profissional/fonte-cadastro-adaptada.js';
import { ConexaoBanco } from './infrastructure/database/conexao-banco.js';
import { criarDataSource } from './infrastructure/database/data-source.js';
import { VerificadorBanco } from './infrastructure/database/verificador-banco.js';
import { NOME_SERVICO, criarLogger } from './infrastructure/logging/opcoes-logger.js';
import { BarramentoEventosEmMemoria } from './infrastructure/messaging/barramento-eventos-memoria.js';
import { ClienteRpc } from './infrastructure/mensageria/rabbitmq/cliente-rpc.js';
import {
  ConexaoRabbitMQ,
  SEM_INSTRUMENTACAO,
  type InstrumentacaoMensageria,
} from './infrastructure/mensageria/rabbitmq/conexao-rabbitmq.js';
import { ConsumidorConfiguracaoDinamica } from './infrastructure/mensageria/rabbitmq/consumidor-configuracao-dinamica.js';
import { PublicadorAtualizacoesProjetoRabbitMQ } from './infrastructure/mensageria/rabbitmq/publicador-atualizacoes-projeto.js';
import { PublicadorConfirmado } from './infrastructure/mensageria/rabbitmq/publicador-confirmado.js';
import { VerificadorRabbitMQ } from './infrastructure/mensageria/rabbitmq/verificador-rabbitmq.js';
import { MedidorRecomendacaoPrometheus } from './infrastructure/metricas/medidor-recomendacao-prometheus.js';
import {
  criarContadorConsultasCache,
  registrarMedidorEntradasCache,
} from './infrastructure/metricas/metricas-cache.js';
import { MedidoresConfiguracaoPrometheus } from './infrastructure/metricas/metricas-configuracao.js';
import { criarRegistroMetricasNegocio } from './infrastructure/metricas/metricas-negocio.js';
import { registrarMedidorPrecisao } from './infrastructure/metricas/precisao-recomendacao.js';
import { criarInstrumentacaoMensageria } from './infrastructure/observabilidade/instrumentacao-mensageria.js';
import { criarMetricas, type Metricas } from './infrastructure/observabilidade/metricas.js';
import { AmostradorAjustavel } from './infrastructure/observabilidade/rastreamento.js';
import {
  CaixaMensagensMemoria,
  PublicadorExternoMemoria,
  RegistroAuditoriaLog,
  ServicoEmailSimulado,
} from './infrastructure/notifications/canais-simulados.js';
import {
  DepositoObjetosTypeorm,
  LivroTransacoesTypeorm,
  RepositorioPagamentosTypeorm,
} from './infrastructure/repositories/repositorios-integracoes.js';
import { CadastroProfissionaisRemoto } from './infrastructure/repositories/cadastro-profissionais-remoto.js';
import { RepositorioProfissionaisResiliente } from './infrastructure/repositories/repositorio-profissionais-resiliente.js';
import { DisjuntorCircuito } from './infrastructure/resiliencia/disjuntor.js';
import { RepositorioProjetosTypeorm } from './infrastructure/repositories/repositorio-projetos-typeorm.js';
import {
  CaixaMensagensTypeorm,
  RegistroAuditoriaTypeorm,
  RepositorioConvitesTypeorm,
  RepositorioRecomendacoesTypeorm,
} from './infrastructure/repositories/repositorios-typeorm.js';

export interface CanaisSaida {
  readonly email: ServicoEmail;
  readonly caixa: CaixaMensagens;
  readonly auditoria: RegistroAuditoria;
  readonly publicador: PublicadorExterno;
}

export interface CanaisSaidaMemoria extends CanaisSaida {
  readonly email: ServicoEmailSimulado;
  readonly caixa: CaixaMensagensMemoria;
  readonly auditoria: RegistroAuditoriaLog;
  readonly publicador: PublicadorExternoMemoria;
}

export interface CanaisSaidaContainer extends CanaisSaida {
  readonly email: ServicoEmailSimulado;
  readonly caixa: CaixaMensagensTypeorm;
  readonly auditoria: RegistroAuditoriaTypeorm;
  readonly publicador: PublicadorExternoMemoria;
}

export interface Container extends DependenciasApi {
  readonly config: Config;
  readonly logger: Pino;
  readonly dataSource: DataSource;
  readonly conexao: ConexaoBanco;
  readonly mensageria: ConexaoRabbitMQ;
  readonly publicadorMensageria: PublicadorConfirmado;
  readonly verificadorRabbitMQ: VerificadorRabbitMQ;
  readonly parametros: ParametrosRecomendacao;
  readonly registroEstrategias: RegistroEstrategias;
  readonly registroFabricas: RegistroFabricas;
  readonly modelos: CatalogoModelos;
  readonly sistema: SistemaRecomendacao;
  readonly cadastroInterno: CadastroInterno;
  readonly cadastroProfissionais: RepositorioProfissionaisResiliente;
  readonly repositorioProjetos: RepositorioProjetosTypeorm;
  readonly repositorioConvites: RepositorioConvitesTypeorm;
  readonly repositorioRecomendacoes: RepositorioRecomendacoesTypeorm;
  readonly repositorioPagamentos: RepositorioPagamentosTypeorm;
  readonly depositoObjetos: DepositoObjetosTypeorm;
  readonly livroTransacoes: LivroTransacoesTypeorm;
  readonly cacheRecomendacoes: CacheRecomendacoes;
  readonly metricas: Metricas;
  readonly medidorPrecisao: ReturnType<typeof registrarMedidorPrecisao>;
  readonly medidoresConfiguracao: MedidoresConfiguracaoPrometheus;
  readonly aplicarConfiguracao: AplicarConfiguracaoDinamica;
  readonly consumidorConfiguracao: ConsumidorConfiguracaoDinamica;
  readonly decoradores: MontadorDecoradores;
  readonly barramento: BarramentoEventosEmMemoria;
  readonly canais: CanaisSaidaContainer;
  encerrar(): Promise<void>;
}

export function criarRegistroEstrategias(): RegistroEstrategias {
  return new RegistroEstrategias([
    new SimilaridadeCosseno(),
    new FiltragemColaborativa(),
    new RegrasOrcamento(),
  ]);
}

export function criarRegistroFabricas(dependencias: DependenciasFabrica): RegistroFabricas {
  return new RegistroFabricas([
    new FabricaDocumentario(dependencias),
    new FabricaAnimacao(dependencias),
    new FabricaPublicitario(dependencias),
    new FabricaFiccao(dependencias),
  ]);
}

export function criarCanaisSaida(logger?: Logger): CanaisSaidaMemoria {
  return {
    email: new ServicoEmailSimulado(logger),
    caixa: new CaixaMensagensMemoria(),
    auditoria: new RegistroAuditoriaLog(logger),
    publicador: new PublicadorExternoMemoria(logger),
  };
}

export interface DependenciasObservadores {
  readonly canais: CanaisSaida;
  readonly atualizador: AtualizadorComposicao;
}

export function criarObservadores({ canais, atualizador }: DependenciasObservadores): Observador[] {
  return [
    new NotificadorEmail(canais.email),
    new NotificadorInterno(canais.caixa),
    new AuditoriaRecomendacao(canais.auditoria, new Set([atualizador.nome, ORIGEM_EXPIRACAO])),
    atualizador,
    new PublicadorIntegracao(canais.publicador),
  ];
}

export const TOPICOS_PRODUCAO = ['financeiro.equipe-formada'] as const;

export interface DependenciasObservadoresProducao extends DependenciasObservadores {
  readonly encaminhador: EncaminhadorEventosProjeto;
  readonly coletor?: ColetorMetricasNegocio;
}

export function criarObservadoresProducao({
  canais,
  atualizador,
  encaminhador,
  coletor,
}: DependenciasObservadoresProducao): Observador[] {
  return [
    new AuditoriaRecomendacao(canais.auditoria, new Set([atualizador.nome, ORIGEM_EXPIRACAO])),
    atualizador,
    encaminhador,
    new PublicadorIntegracao(canais.publicador, TOPICOS_PRODUCAO),
    ...(coletor ? [coletor] : []),
  ];
}

export function registrarObservadores(sujeito: Sujeito, observadores: readonly Observador[]): void {
  for (const observador of observadores) {
    sujeito.adicionarObservador(observador);
  }
}

export interface OpcoesContainer {
  readonly relogio?: Relogio;
  readonly conexaoMensageria?: ConexaoRabbitMQ;
  readonly cadastroProfissionais?: CadastroInterno;
  readonly publicadorAtualizacoes?: PublicadorAtualizacoesProjeto;
  readonly encaminhamento?: Omit<OpcoesEncaminhador, 'logger'>;
  readonly controleAmostragem?: ControleAmostragem;
}

export function criarCadastroRemoto(
  config: Config,
  mensageria: ConexaoRabbitMQ,
  logger: Pino,
  instrumentacao: InstrumentacaoMensageria = SEM_INSTRUMENTACAO,
): CadastroProfissionaisRemoto {
  return new CadastroProfissionaisRemoto(
    new ClienteRpc<RespostaProfissionais>(
      mensageria,
      {
        filaRequisicao: FILAS.CONSULTA_PROFISSIONAIS,
        prefixoResposta: PREFIXO_FILA_RESPOSTA,
        timeoutMs: config.resiliencia.cadastroTimeoutMs,
        validarResposta: ehRespostaProfissionais,
        instrumentacao,
      },
      logger,
    ),
  );
}

export function criarContainer(
  config: Config,
  logger: Pino = criarLogger(config),
  opcoes: OpcoesContainer = {},
): Container {
  const relogio = opcoes.relogio ?? relogioDoSistema;
  const metricas = criarMetricas({ servico: NOME_SERVICO });
  const instrumentacao = criarInstrumentacaoMensageria(metricas);
  const controleAmostragem =
    opcoes.controleAmostragem ?? new AmostradorAjustavel(config.rastreamento.amostragem);
  const dataSource = criarDataSource(config.banco);
  const conexao = new ConexaoBanco(dataSource);
  const mensageria =
    opcoes.conexaoMensageria ??
    new ConexaoRabbitMQ(
      {
        host: config.mensageria.host,
        porta: config.mensageria.porta,
        usuario: config.mensageria.usuario,
        senha: config.mensageria.senha,
        vhost: config.mensageria.vhost,
        nomeConexao: 'cinebridge-api',
      },
      logger,
      { intervaloReconexaoMs: config.mensageria.reconexaoMs },
    );
  const publicadorMensageria = new PublicadorConfirmado(mensageria, logger, {
    limiteConexaoMs: config.mensageria.publicacaoTimeoutMs,
    limiteConfirmacaoMs: config.mensageria.publicacaoTimeoutMs,
    instrumentacao,
  });
  const verificadorRabbitMQ = new VerificadorRabbitMQ(mensageria);
  const parametros = resolverParametros();
  const registroEstrategias = criarRegistroEstrategias();
  const cadastroInterno =
    opcoes.cadastroProfissionais ?? criarCadastroRemoto(config, mensageria, logger, instrumentacao);
  const adaptadorProfissional = criarAdaptadorProfissional(
    config.integracoes.profissionais,
    cadastroInterno,
  );
  const fonteCadastro = new FonteCadastroAdaptada(adaptadorProfissional);
  const cadastroProfissionais = new RepositorioProfissionaisResiliente(
    fonteCadastro,
    new DisjuntorCircuito({
      nome: 'cadastro-profissionais',
      limiteFalhas: config.resiliencia.circuitoLimiteFalhas,
      esperaMs: config.resiliencia.circuitoEsperaMs,
    }),
    { ttlMs: config.resiliencia.cacheTtlMs, timeoutMs: config.resiliencia.cadastroTimeoutMs },
    relogioDoSistema,
    logger,
  );
  const consultarSaude = new ConsultarSaude([
    new VerificadorBanco(dataSource, undefined, conexao),
    verificadorRabbitMQ,
  ]);
  const canais: CanaisSaidaContainer = {
    email: new ServicoEmailSimulado(logger),
    caixa: new CaixaMensagensTypeorm(dataSource),
    auditoria: new RegistroAuditoriaTypeorm(dataSource, logger),
    publicador: new PublicadorExternoMemoria(logger),
  };
  const registroFabricas = criarRegistroFabricas({ caixa: canais.caixa });
  const modelos = new CatalogoModelos(criarModelosPadrao(registroFabricas));
  const repositorioProjetos = new RepositorioProjetosTypeorm(dataSource, registroFabricas);
  const repositorioConvites = new RepositorioConvitesTypeorm(dataSource);
  const repositorioRecomendacoes = new RepositorioRecomendacoesTypeorm(dataSource);
  const repositorioPagamentos = new RepositorioPagamentosTypeorm(dataSource);
  const depositoObjetos = new DepositoObjetosTypeorm(dataSource);
  const livroTransacoes = new LivroTransacoesTypeorm(dataSource);
  const cacheRecomendacoes = new CacheRecomendacoes({
    ttlMs: config.recomendacao.cacheTtlMs,
    maximo: config.recomendacao.cacheMaximo,
    relogio,
    aoConsultar: criarContadorConsultasCache(metricas),
  });
  registrarMedidorEntradasCache(metricas, cacheRecomendacoes);
  const decoradores = new MontadorDecoradores(
    {
      cache: cacheRecomendacoes,
      auditoria: canais.auditoria,
      fabricas: registroFabricas,
      estrategias: registroEstrategias,
      relogio,
      logger,
    },
    config.recomendacao.decoradores,
  );
  const barramento = new BarramentoEventosEmMemoria((falha) => {
    logger.error(
      {
        observador: falha.observador,
        eventoId: falha.evento.id,
        tipo: falha.evento.tipo,
        err: falha.erro,
      },
      'Observador falhou ao processar evento',
    );
  });
  const sistema = new SistemaRecomendacao({
    repositorio: cadastroProfissionais,
    conectarCadastro: (adaptador) => {
      fonteCadastro.usar(adaptador);
      cadastroProfissionais.invalidar();
      return cadastroProfissionais;
    },
    fabricas: registroFabricas,
    estrategias: registroEstrategias,
    sujeito: barramento,
    parametros,
    relogio,
    medidor: new MedidorRecomendacaoPrometheus(metricas),
  });
  const medidoresConfiguracao = new MedidoresConfiguracaoPrometheus(
    metricas,
    [...registroEstrategias.nomes, ESTRATEGIA_DO_TIPO],
    {
      revisao: 0,
      estrategiaPrincipal: ESTRATEGIA_DO_TIPO,
      cacheTtlMs: cacheRecomendacoes.ttlMs,
      cacheMaximo: cacheRecomendacoes.maximo,
      amostragem: controleAmostragem.razao,
    },
  );
  const aplicarConfiguracao = new AplicarConfiguracaoDinamica({
    sistema,
    cache: cacheRecomendacoes,
    amostragem: controleAmostragem,
    medidores: medidoresConfiguracao,
    logger,
  });
  const consumidorConfiguracao = new ConsumidorConfiguracaoDinamica(
    mensageria,
    aplicarConfiguracao,
    logger,
    { instrumentacao },
  );
  sistema.configurarAdaptadores(
    criarAdaptadorArmazenamento(
      config.integracoes.armazenamento,
      depositoObjetos,
      config.integracoes.diretorioLocal,
    ),
    criarAdaptadorPagamento(config.integracoes.pagamento, livroTransacoes),
    adaptadorProfissional,
  );
  const atualizador = new AtualizadorComposicao({
    projetos: repositorioProjetos,
    recomendacoes: repositorioRecomendacoes,
    sistema,
    decoradores,
  });
  const encaminhador = new EncaminhadorEventosProjeto(
    repositorioProjetos,
    opcoes.publicadorAtualizacoes ??
      new PublicadorAtualizacoesProjetoRabbitMQ(publicadorMensageria),
    { ...opcoes.encaminhamento, logger },
  );
  registrarObservadores(
    barramento,
    criarObservadoresProducao({
      canais,
      atualizador,
      encaminhador,
      coletor: new ColetorMetricasNegocio(
        criarRegistroMetricasNegocio(metricas, registroEstrategias.nomes),
      ),
    }),
  );
  const casos = criarCasosDeUso(
    {
      projetos: repositorioProjetos,
      convites: repositorioConvites,
      recomendacoes: repositorioRecomendacoes,
      pagamentos: repositorioPagamentos,
      decoradores,
      estrategias: registroEstrategias,
      fabricas: registroFabricas,
      modelos,
      sistema,
      parametros,
      relogio,
    },
    { auditoria: canais.auditoria, mensagens: canais.caixa },
  );

  return {
    casos,
    config,
    logger,
    dataSource,
    conexao,
    mensageria,
    publicadorMensageria,
    verificadorRabbitMQ,
    consultarSaude,
    parametros,
    registroEstrategias,
    registroFabricas,
    modelos,
    sistema,
    cadastroInterno,
    cadastroProfissionais,
    repositorioProjetos,
    repositorioConvites,
    repositorioRecomendacoes,
    repositorioPagamentos,
    depositoObjetos,
    livroTransacoes,
    cacheRecomendacoes,
    metricas,
    medidorPrecisao: registrarMedidorPrecisao(metricas),
    medidoresConfiguracao,
    aplicarConfiguracao,
    consumidorConfiguracao,
    decoradores,
    barramento,
    canais,
    async encerrar() {
      conexao.parar();
      await barramento.aguardarEntregas();
      await consumidorConfiguracao.parar();
      await mensageria.encerrar();
      if (dataSource.isInitialized) {
        await dataSource.destroy();
      }
    },
  };
}
