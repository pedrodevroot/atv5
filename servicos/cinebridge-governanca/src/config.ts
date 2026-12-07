import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import Type, { type Static } from 'typebox';
import Value from 'typebox/value';

const AMBIENTES = ['development', 'test', 'production'] as const;
const NIVEIS_LOG = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

export const PADRAO_DURACAO = '^[0-9]+(ms|s|m|h|d|w|y)$';
export const SOCKET_DOCKER_UNIX = '/var/run/docker.sock';
export const SOCKET_DOCKER_WINDOWS = '//./pipe/docker_engine';
export const SELETOR_LOGS_PADRAO = '{servico=~".+",servico!="cinebridge-governanca"}';
export const SERVICOS_ESCALA_PADRAO =
  'cinebridge-api,cinebridge-profissionais,cinebridge-projetos,cinebridge-notificacoes';

const Duracao = (padrao: string) => Type.String({ pattern: PADRAO_DURACAO, default: padrao });
const Intervalo = (padrao: number) =>
  Type.Integer({ minimum: 1_000, maximum: 86_400_000, default: padrao });
const Fracao = (padrao: number) => Type.Number({ minimum: 0, maximum: 1, default: padrao });
const Percentual = (padrao: number) =>
  Type.Number({ minimum: 0, maximum: 10_000, default: padrao });
const Bytes = (padrao: number) => Type.Integer({ minimum: 1, default: padrao });

const EsquemaAmbiente = Type.Object({
  NODE_ENV: Type.Enum(AMBIENTES, { default: 'development' }),
  HOST: Type.String({ minLength: 1, default: '0.0.0.0' }),
  PORT: Type.Integer({ minimum: 0, maximum: 65535, default: 3004 }),
  LOG_LEVEL: Type.Enum(NIVEIS_LOG, { default: 'info' }),
  RABBITMQ_HOST: Type.String({ minLength: 1, default: 'localhost' }),
  RABBITMQ_PORT: Type.Integer({ minimum: 1, maximum: 65535, default: 5672 }),
  RABBITMQ_USER: Type.String({ minLength: 1, default: 'guest' }),
  RABBITMQ_PASSWORD: Type.String({ minLength: 1, default: 'guest' }),
  RABBITMQ_VHOST: Type.String({ minLength: 1, default: '/' }),
  RABBITMQ_RECONEXAO_MS: Type.Integer({ minimum: 100, maximum: 600_000, default: 2000 }),
  PROMETHEUS_URL: Type.String({ minLength: 1, default: 'http://localhost:9090' }),
  LOKI_API_URL: Type.String({ minLength: 1, default: 'http://localhost:3100' }),
  DOCKER_SOCKET: Type.Optional(Type.String({ minLength: 1 })),
  DOCKER_REDE: Type.String({ minLength: 1, default: 'cinebridge-net' }),
  OTEL_EXPORTER_OTLP_ENDPOINT: Type.String({ minLength: 1, default: 'http://localhost:4318' }),
  RASTREAMENTO_ATIVO: Type.Boolean({ default: true }),
  RASTREAMENTO_AMOSTRAGEM: Fracao(1),
  GOVERNANCA_DIRETORIO_DADOS: Type.String({ minLength: 1, default: '/dados' }),
  GOVERNANCA_DIRETORIO_VOLUMES: Type.String({ minLength: 1, default: '/volumes' }),
  GOVERNANCA_INTERVALO_AVALIACAO_MS: Intervalo(30_000),
  GOVERNANCA_INTERVALO_COLETA_DOCKER_MS: Intervalo(15_000),
  GOVERNANCA_INTERVALO_COLETA_VOLUMES_MS: Intervalo(300_000),
  REGRA_LATENCIA_LIMITE_S: Type.Number({ exclusiveMinimum: 0, default: 2 }),
  REGRA_LATENCIA_JANELA: Duracao('5m'),
  REGRA_LATENCIA_PASSO: Duracao('15s'),
  REGRA_LATENCIA_FILTRO_ESTRATEGIA: Type.String({ minLength: 1, default: 'recomendador-.+' }),
  REGRA_LATENCIA_ESTRATEGIA_RAPIDA: Type.String({
    minLength: 1,
    maxLength: 64,
    default: 'regras-orcamento',
  }),
  REGRA_CACHE_ACERTO_MINIMO: Fracao(0.3),
  REGRA_CACHE_ACERTO_MAXIMO: Fracao(0.8),
  REGRA_CACHE_JANELA: Duracao('5m'),
  REGRA_CACHE_CONSULTAS_MINIMAS: Type.Integer({ minimum: 1, default: 20 }),
  REGRA_CACHE_INTERVALO_MINIMO_MS: Type.Integer({ minimum: 0, default: 300_000 }),
  REGRA_CACHE_TTL_MINIMO_MS: Type.Integer({ minimum: 1_000, maximum: 86_400_000, default: 5_000 }),
  REGRA_CACHE_TTL_MAXIMO_MS: Type.Integer({
    minimum: 1_000,
    maximum: 86_400_000,
    default: 600_000,
  }),
  REGRA_CACHE_MAXIMO_LIMITE: Type.Integer({ minimum: 1, maximum: 100_000, default: 5_000 }),
  REGRA_CPU_ALTA_PERCENTUAL: Percentual(70),
  REGRA_CPU_ALTA_JANELA: Duracao('10m'),
  REGRA_CPU_BAIXA_PERCENTUAL: Percentual(30),
  REGRA_CPU_BAIXA_JANELA: Duracao('10m'),
  REGRA_CPU_PASSO: Duracao('30s'),
  REGRA_REPLICAS_MAXIMAS: Type.Integer({ minimum: 0, maximum: 20, default: 2 }),
  REGRA_ESCALA_INTERVALO_MINIMO_MS: Type.Integer({ minimum: 0, default: 600_000 }),
  REGRA_ESCALA_SERVICOS: Type.String({ default: SERVICOS_ESCALA_PADRAO }),
  REGRA_VOLUMES_JANELA: Duracao('1h'),
  REGRA_VOLUMES_INTERVALO_MINIMO_MS: Type.Integer({ minimum: 0, default: 3_600_000 }),
  REGRA_LOGS_CRESCIMENTO_BYTES: Bytes(268_435_456),
  REGRA_LOGS_RETER: Duracao('24h'),
  REGRA_LOGS_SELETOR: Type.String({ minLength: 1, default: SELETOR_LOGS_PADRAO }),
  REGRA_TRACES_CRESCIMENTO_BYTES: Bytes(268_435_456),
  REGRA_TRACES_AMOSTRAGEM_MINIMA: Fracao(0.1),
});

type Ambiente = Static<typeof EsquemaAmbiente>;

export type NivelLog = (typeof NIVEIS_LOG)[number];

export interface ConfigRabbitMQ {
  host: string;
  porta: number;
  usuario: string;
  senha: string;
  vhost: string;
  reconexaoMs: number;
}

export interface ParametrosRegras {
  latencia: {
    limiteS: number;
    janela: string;
    passo: string;
    filtroEstrategia: string;
    estrategiaRapida: string;
  };
  cache: {
    acertoMinimo: number;
    acertoMaximo: number;
    janela: string;
    consultasMinimas: number;
    intervaloMinimoMs: number;
    ttlMinimoMs: number;
    ttlMaximoMs: number;
    maximoLimite: number;
  };
  escala: {
    cpuAltaPercentual: number;
    cpuAltaJanela: string;
    cpuBaixaPercentual: number;
    cpuBaixaJanela: string;
    passo: string;
    replicasMaximas: number;
    intervaloMinimoMs: number;
    servicos: string[];
  };
  volumes: {
    janela: string;
    intervaloMinimoMs: number;
    logsCrescimentoBytes: number;
    logsReter: string;
    logsSeletor: string;
    tracesCrescimentoBytes: number;
    tracesAmostragemMinima: number;
  };
}

export interface Config {
  ambiente: (typeof AMBIENTES)[number];
  servidor: { host: string; porta: number };
  log: { nivel: NivelLog };
  rabbitmq: ConfigRabbitMQ;
  prometheus: { url: string };
  loki: { url: string };
  docker: { socket: string; rede: string };
  rastreamento: { endpointOtlp: string; ativo: boolean; amostragem: number };
  governanca: {
    diretorioDados: string;
    diretorioVolumes: string;
    intervaloAvaliacaoMs: number;
    intervaloColetaDockerMs: number;
    intervaloColetaVolumesMs: number;
  };
  regras: ParametrosRegras;
}

export class ErroConfiguracao extends Error {
  constructor(readonly problemas: string[]) {
    super(`Configuração inválida: ${problemas.join('; ')}`);
    this.name = 'ErroConfiguracao';
  }
}

export function carregarArquivoEnv(caminho = resolve(process.cwd(), '.env')): boolean {
  if (!existsSync(caminho)) {
    return false;
  }
  process.loadEnvFile(caminho);
  return true;
}

export function socketDockerPadrao(plataforma: NodeJS.Platform = process.platform): string {
  return plataforma === 'win32' ? SOCKET_DOCKER_WINDOWS : SOCKET_DOCKER_UNIX;
}

export function separarLista(valor: string): string[] {
  return [
    ...new Set(
      valor
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0),
    ),
  ];
}

export function carregarConfig(
  variaveis: NodeJS.ProcessEnv = process.env,
  plataforma: NodeJS.Platform = process.platform,
): Config {
  const entrada = Object.fromEntries(
    Object.keys(EsquemaAmbiente.properties).flatMap((chave) => {
      const valor = variaveis[chave];
      return valor === undefined || valor === '' ? [] : [[chave, valor]];
    }),
  );
  const convertido = Value.Convert(EsquemaAmbiente, Value.Default(EsquemaAmbiente, entrada));

  if (!Value.Check(EsquemaAmbiente, convertido)) {
    const problemas = Value.Errors(EsquemaAmbiente, convertido).map(
      (erro) => `${erro.instancePath.replace('/', '') || 'raiz'}: ${erro.message}`,
    );
    throw new ErroConfiguracao([...new Set(problemas)]);
  }

  const problemas = validarCoerencia(convertido);
  if (problemas.length > 0) {
    throw new ErroConfiguracao(problemas);
  }

  return mapearConfig(convertido, plataforma);
}

function validarCoerencia(ambiente: Ambiente): string[] {
  const problemas: string[] = [];
  if (ambiente.REGRA_CACHE_ACERTO_MINIMO >= ambiente.REGRA_CACHE_ACERTO_MAXIMO) {
    problemas.push('REGRA_CACHE_ACERTO_MINIMO: deve ser menor que REGRA_CACHE_ACERTO_MAXIMO');
  }
  if (ambiente.REGRA_CACHE_TTL_MINIMO_MS > ambiente.REGRA_CACHE_TTL_MAXIMO_MS) {
    problemas.push(
      'REGRA_CACHE_TTL_MINIMO_MS: deve ser menor ou igual a REGRA_CACHE_TTL_MAXIMO_MS',
    );
  }
  if (ambiente.REGRA_CPU_BAIXA_PERCENTUAL >= ambiente.REGRA_CPU_ALTA_PERCENTUAL) {
    problemas.push('REGRA_CPU_BAIXA_PERCENTUAL: deve ser menor que REGRA_CPU_ALTA_PERCENTUAL');
  }
  if (separarLista(ambiente.REGRA_ESCALA_SERVICOS).length === 0) {
    problemas.push('REGRA_ESCALA_SERVICOS: informe ao menos um serviço');
  }
  return problemas;
}

function mapearConfig(ambiente: Ambiente, plataforma: NodeJS.Platform): Config {
  return {
    ambiente: ambiente.NODE_ENV,
    servidor: { host: ambiente.HOST, porta: ambiente.PORT },
    log: { nivel: ambiente.LOG_LEVEL },
    rabbitmq: {
      host: ambiente.RABBITMQ_HOST,
      porta: ambiente.RABBITMQ_PORT,
      usuario: ambiente.RABBITMQ_USER,
      senha: ambiente.RABBITMQ_PASSWORD,
      vhost: ambiente.RABBITMQ_VHOST,
      reconexaoMs: ambiente.RABBITMQ_RECONEXAO_MS,
    },
    prometheus: { url: semBarraFinal(ambiente.PROMETHEUS_URL) },
    loki: { url: semBarraFinal(ambiente.LOKI_API_URL) },
    docker: {
      socket: ambiente.DOCKER_SOCKET ?? socketDockerPadrao(plataforma),
      rede: ambiente.DOCKER_REDE,
    },
    rastreamento: {
      endpointOtlp: semBarraFinal(ambiente.OTEL_EXPORTER_OTLP_ENDPOINT),
      ativo: ambiente.RASTREAMENTO_ATIVO,
      amostragem: ambiente.RASTREAMENTO_AMOSTRAGEM,
    },
    governanca: {
      diretorioDados: ambiente.GOVERNANCA_DIRETORIO_DADOS,
      diretorioVolumes: ambiente.GOVERNANCA_DIRETORIO_VOLUMES,
      intervaloAvaliacaoMs: ambiente.GOVERNANCA_INTERVALO_AVALIACAO_MS,
      intervaloColetaDockerMs: ambiente.GOVERNANCA_INTERVALO_COLETA_DOCKER_MS,
      intervaloColetaVolumesMs: ambiente.GOVERNANCA_INTERVALO_COLETA_VOLUMES_MS,
    },
    regras: {
      latencia: {
        limiteS: ambiente.REGRA_LATENCIA_LIMITE_S,
        janela: ambiente.REGRA_LATENCIA_JANELA,
        passo: ambiente.REGRA_LATENCIA_PASSO,
        filtroEstrategia: ambiente.REGRA_LATENCIA_FILTRO_ESTRATEGIA,
        estrategiaRapida: ambiente.REGRA_LATENCIA_ESTRATEGIA_RAPIDA,
      },
      cache: {
        acertoMinimo: ambiente.REGRA_CACHE_ACERTO_MINIMO,
        acertoMaximo: ambiente.REGRA_CACHE_ACERTO_MAXIMO,
        janela: ambiente.REGRA_CACHE_JANELA,
        consultasMinimas: ambiente.REGRA_CACHE_CONSULTAS_MINIMAS,
        intervaloMinimoMs: ambiente.REGRA_CACHE_INTERVALO_MINIMO_MS,
        ttlMinimoMs: ambiente.REGRA_CACHE_TTL_MINIMO_MS,
        ttlMaximoMs: ambiente.REGRA_CACHE_TTL_MAXIMO_MS,
        maximoLimite: ambiente.REGRA_CACHE_MAXIMO_LIMITE,
      },
      escala: {
        cpuAltaPercentual: ambiente.REGRA_CPU_ALTA_PERCENTUAL,
        cpuAltaJanela: ambiente.REGRA_CPU_ALTA_JANELA,
        cpuBaixaPercentual: ambiente.REGRA_CPU_BAIXA_PERCENTUAL,
        cpuBaixaJanela: ambiente.REGRA_CPU_BAIXA_JANELA,
        passo: ambiente.REGRA_CPU_PASSO,
        replicasMaximas: ambiente.REGRA_REPLICAS_MAXIMAS,
        intervaloMinimoMs: ambiente.REGRA_ESCALA_INTERVALO_MINIMO_MS,
        servicos: separarLista(ambiente.REGRA_ESCALA_SERVICOS),
      },
      volumes: {
        janela: ambiente.REGRA_VOLUMES_JANELA,
        intervaloMinimoMs: ambiente.REGRA_VOLUMES_INTERVALO_MINIMO_MS,
        logsCrescimentoBytes: ambiente.REGRA_LOGS_CRESCIMENTO_BYTES,
        logsReter: ambiente.REGRA_LOGS_RETER,
        logsSeletor: ambiente.REGRA_LOGS_SELETOR,
        tracesCrescimentoBytes: ambiente.REGRA_TRACES_CRESCIMENTO_BYTES,
        tracesAmostragemMinima: ambiente.REGRA_TRACES_AMOSTRAGEM_MINIMA,
      },
    },
  };
}

function semBarraFinal(url: string): string {
  return url.replace(/\/+$/, '');
}
