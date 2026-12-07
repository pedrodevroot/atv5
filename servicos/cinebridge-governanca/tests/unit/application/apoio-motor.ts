import type { ParametrosRegras } from '../../../src/config.js';
import type { ConfiguracaoDinamica } from '../../../src/contratos/configuracao-dinamica.js';
import type { DependenciasMotor } from '../../../src/application/motor-governanca.js';
import type { AmostraMetrica } from '../../../src/application/ports/consulta-metricas.js';
import type { LoggerGovernanca } from '../../../src/application/ports/logger-governanca.js';
import type { MedidoresGovernanca } from '../../../src/application/ports/medidores-governanca.js';
import type {
  OrquestradorReplicas,
  ReplicaServico,
} from '../../../src/application/ports/orquestrador-replicas.js';
import type { RastreadorAcoes } from '../../../src/application/ports/rastreador-acoes.js';
import type { EntradaAuditoria } from '../../../src/application/ports/registro-auditoria.js';
import type { PedidoExclusaoLogs } from '../../../src/application/ports/rotacao-logs.js';
import type { EstadoGovernanca } from '../../../src/domain/estado-governanca.js';

export interface RegistroLog {
  readonly nivel: 'info' | 'warn' | 'error' | 'debug';
  readonly dados: object;
  readonly mensagem: string;
}

export function criarLoggerTeste(): { logger: LoggerGovernanca; registros: RegistroLog[] } {
  const registros: RegistroLog[] = [];
  const registrar =
    (nivel: RegistroLog['nivel']) =>
    (dados: object, mensagem: string): void => {
      registros.push({ nivel, dados, mensagem });
    };
  return {
    logger: {
      info: registrar('info'),
      warn: registrar('warn'),
      error: registrar('error'),
      debug: registrar('debug'),
    },
    registros,
  };
}

export const PARAMETROS_TESTE: ParametrosRegras = {
  latencia: {
    limiteS: 2,
    janela: '5m',
    passo: '15s',
    filtroEstrategia: 'recomendador-.+',
    estrategiaRapida: 'regras-orcamento',
  },
  cache: {
    acertoMinimo: 0.3,
    acertoMaximo: 0.8,
    janela: '5m',
    consultasMinimas: 20,
    intervaloMinimoMs: 300_000,
    ttlMinimoMs: 5_000,
    ttlMaximoMs: 600_000,
    maximoLimite: 5_000,
  },
  escala: {
    cpuAltaPercentual: 70,
    cpuAltaJanela: '10m',
    cpuBaixaPercentual: 30,
    cpuBaixaJanela: '10m',
    passo: '30s',
    replicasMaximas: 2,
    intervaloMinimoMs: 600_000,
    servicos: ['cinebridge-api', 'cinebridge-projetos'],
  },
  volumes: {
    janela: '1h',
    intervaloMinimoMs: 3_600_000,
    logsCrescimentoBytes: 100,
    logsReter: '24h',
    logsSeletor: '{servico=~".+"}',
    tracesCrescimentoBytes: 100,
    tracesAmostragemMinima: 0.1,
  },
};

export class ConsultaFalsa {
  readonly respostas = new Map<string, AmostraMetrica[] | Error>();
  readonly consultas: string[] = [];

  definir(trecho: string, valor: number | AmostraMetrica[] | Error): void {
    this.respostas.set(trecho, typeof valor === 'number' ? [{ rotulos: {}, valor }] : valor);
  }

  async consultar(promql: string): Promise<AmostraMetrica[]> {
    this.consultas.push(promql);
    for (const [trecho, resposta] of this.respostas) {
      if (promql.startsWith(trecho)) {
        if (resposta instanceof Error) {
          throw resposta;
        }
        return resposta;
      }
    }
    return [];
  }
}

export class OrquestradorFalso implements OrquestradorReplicas {
  replicas: ReplicaServico[] = [];
  falharCriacao = false;
  falharListagem = false;
  readonly criadas: string[] = [];

  async listar(): Promise<ReplicaServico[]> {
    if (this.falharListagem) {
      throw new Error('docker fora');
    }
    return [...this.replicas];
  }

  async criar(servico: string): Promise<ReplicaServico> {
    if (this.falharCriacao) {
      throw new Error('falha ao criar');
    }
    const replica = {
      id: `id-${this.replicas.length + 1}`,
      nome: `${servico}-replica-${this.replicas.length + 1}`,
      servico,
      ativa: true,
    };
    this.replicas.push(replica);
    this.criadas.push(replica.nome);
    return replica;
  }

  async removerTodas(servico: string): Promise<string[]> {
    const removidas = this.replicas.filter((replica) => replica.servico === servico);
    this.replicas = this.replicas.filter((replica) => replica.servico !== servico);
    return removidas.map((replica) => replica.nome);
  }

  async adotar(): Promise<ReplicaServico[]> {
    if (this.falharListagem) {
      throw new Error('docker fora');
    }
    this.replicas = this.replicas.filter((replica) => replica.ativa);
    return [...this.replicas];
  }

  async encerrarTodas(): Promise<string[]> {
    const nomes = this.replicas.map((replica) => replica.nome);
    this.replicas = [];
    return nomes;
  }
}

export class MedidoresFalsos implements MedidoresGovernanca {
  readonly avaliacoes: string[] = [];
  readonly acoes: string[] = [];
  readonly replicas = new Map<string, number>();
  revisao: number | undefined;

  contarAvaliacao(regra: string, resultado: string): void {
    this.avaliacoes.push(`${regra}:${resultado}`);
  }
  contarAcao(regra: string, acao: string): void {
    this.acoes.push(`${regra}:${acao}`);
  }
  definirReplicas(servico: string, quantidade: number): void {
    this.replicas.set(servico, quantidade);
  }
  definirRevisao(revisao: number): void {
    this.revisao = revisao;
  }
}

export interface Dubles {
  readonly consulta: ConsultaFalsa;
  readonly publicadas: ConfiguracaoDinamica[];
  readonly orquestrador: OrquestradorFalso;
  readonly exclusoes: PedidoExclusaoLogs[];
  readonly entradas: EntradaAuditoria[];
  readonly salvos: EstadoGovernanca[];
  readonly medidores: MedidoresFalsos;
  readonly spans: { nome: string; atributos: object }[];
  readonly razoes: number[];
  readonly registros: RegistroLog[];
  controle: {
    falharPublicacao: boolean;
    estadoSalvo: EstadoGovernanca | Error | undefined;
    agora: Date;
  };
  readonly dependencias: DependenciasMotor;
}

export function criarDubles(): Dubles {
  const consulta = new ConsultaFalsa();
  const publicadas: ConfiguracaoDinamica[] = [];
  const orquestrador = new OrquestradorFalso();
  const exclusoes: PedidoExclusaoLogs[] = [];
  const entradas: EntradaAuditoria[] = [];
  const salvos: EstadoGovernanca[] = [];
  const medidores = new MedidoresFalsos();
  const spans: { nome: string; atributos: object }[] = [];
  const razoes: number[] = [];
  const { logger, registros } = criarLoggerTeste();
  const controle: Dubles['controle'] = {
    falharPublicacao: false,
    estadoSalvo: undefined,
    agora: new Date('2026-12-06T12:00:00.000Z'),
  };
  const rastreador: RastreadorAcoes = {
    executar: (nome, atributos, acao) => {
      spans.push({ nome, atributos });
      return acao('4bf92f3577b34da6a3ce929d0e0e4736');
    },
  };
  return {
    consulta,
    publicadas,
    orquestrador,
    exclusoes,
    entradas,
    salvos,
    medidores,
    spans,
    razoes,
    registros,
    controle,
    dependencias: {
      consulta,
      publicador: {
        publicar: async (configuracao) => {
          if (controle.falharPublicacao) {
            throw new Error('RabbitMQ indisponível');
          }
          publicadas.push(configuracao);
        },
      },
      orquestrador,
      rotacaoLogs: {
        solicitarExclusao: async (pedido) => {
          exclusoes.push(pedido);
        },
      },
      auditoria: {
        registrar: async (entrada) => {
          entradas.push(entrada);
        },
        listar: async () => entradas,
      },
      repositorio: {
        carregar: async () => {
          if (controle.estadoSalvo instanceof Error) {
            throw controle.estadoSalvo;
          }
          return controle.estadoSalvo;
        },
        salvar: async (estado) => {
          salvos.push(estado);
        },
      },
      medidores,
      rastreador,
      amostragem: { definirRazao: (razao) => razoes.push(razao) },
      logger,
      relogio: () => controle.agora,
    },
  };
}
