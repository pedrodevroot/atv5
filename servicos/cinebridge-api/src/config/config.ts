import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Type, { type Static } from 'typebox';
import Value from 'typebox/value';
import type { NomeDecorador } from '../application/strategies/decoradores/montador-decoradores.js';

const AMBIENTES = ['development', 'test', 'production'] as const;
const NIVEIS_LOG = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
const PROVEDORES_ARMAZENAMENTO = ['s3', 'google-cloud', 'local'] as const;
const PROVEDORES_PAGAMENTO = ['stripe', 'pagseguro', 'paypal'] as const;
const PROVEDORES_PROFISSIONAL = ['interno', 'linkedin', 'indeed'] as const;
const DECORADOR = '(cache|auditoria|compressao)';

const EsquemaAmbiente = Type.Object({
  NODE_ENV: Type.Enum(AMBIENTES, { default: 'development' }),
  HOST: Type.String({ minLength: 1, default: '0.0.0.0' }),
  PORT: Type.Integer({ minimum: 0, maximum: 65535, default: 3000 }),
  LOG_LEVEL: Type.Enum(NIVEIS_LOG, { default: 'info' }),
  OTEL_EXPORTER_OTLP_ENDPOINT: Type.String({ minLength: 1, default: 'http://localhost:4318' }),
  RASTREAMENTO_ATIVO: Type.Boolean({ default: true }),
  RASTREAMENTO_AMOSTRAGEM: Type.Number({ minimum: 0, maximum: 1, default: 1 }),
  PRECISAO_AMOSTRA_PROFISSIONAIS: Type.Integer({ minimum: 0, maximum: 100_000, default: 2_000 }),
  PRECISAO_AMOSTRA_PROJETOS: Type.Integer({ minimum: 0, maximum: 1_000, default: 10 }),
  DB_HOST: Type.String({ minLength: 1, default: 'localhost' }),
  DB_PORT: Type.Integer({ minimum: 1, maximum: 65535, default: 5432 }),
  DB_USER: Type.String({ minLength: 1 }),
  DB_PASSWORD: Type.String({ minLength: 1 }),
  DB_NAME: Type.String({ minLength: 1 }),
  DB_SCHEMA: Type.String({ pattern: '^[a-z_][a-z0-9_]{0,62}$', default: 'public' }),
  DB_POOL_MAX: Type.Integer({ minimum: 1, maximum: 200, default: 30 }),
  DB_TIMEOUT_MS: Type.Integer({ minimum: 100, maximum: 60000, default: 5000 }),
  CACHE_TTL_MS: Type.Integer({ minimum: 0, maximum: 86_400_000, default: 300_000 }),
  CADASTRO_TIMEOUT_MS: Type.Integer({ minimum: 100, maximum: 120_000, default: 10_000 }),
  CIRCUITO_LIMITE_FALHAS: Type.Integer({ minimum: 1, maximum: 100, default: 3 }),
  CIRCUITO_ESPERA_MS: Type.Integer({ minimum: 100, maximum: 3_600_000, default: 10_000 }),
  CONVITES_VARREDURA_MS: Type.Integer({ minimum: 1_000, maximum: 86_400_000, default: 60_000 }),
  ARMAZENAMENTO_PROVEDOR: Type.Enum(PROVEDORES_ARMAZENAMENTO, { default: 's3' }),
  ARMAZENAMENTO_LOCAL_DIR: Type.String({
    minLength: 1,
    default: join(tmpdir(), 'cinebridge-arquivos'),
  }),
  PAGAMENTO_PROVEDOR: Type.Enum(PROVEDORES_PAGAMENTO, { default: 'stripe' }),
  PROFISSIONAIS_PROVEDOR: Type.Enum(PROVEDORES_PROFISSIONAL, { default: 'interno' }),
  DECORADORES: Type.String({ pattern: `^(${DECORADOR}(,${DECORADOR})*)?$`, default: '' }),
  CACHE_RECOMENDACOES_TTL_MS: Type.Integer({
    minimum: 1_000,
    maximum: 86_400_000,
    default: 60_000,
  }),
  CACHE_RECOMENDACOES_MAXIMO: Type.Integer({ minimum: 1, maximum: 100_000, default: 500 }),
  RABBITMQ_HOST: Type.String({ minLength: 1, default: 'localhost' }),
  RABBITMQ_PORT: Type.Integer({ minimum: 1, maximum: 65535, default: 5672 }),
  RABBITMQ_USER: Type.String({ minLength: 1, default: 'guest' }),
  RABBITMQ_PASSWORD: Type.String({ minLength: 1, default: 'guest' }),
  RABBITMQ_VHOST: Type.String({ minLength: 1, default: '/' }),
  RABBITMQ_RECONEXAO_MS: Type.Integer({ minimum: 100, maximum: 600_000, default: 2_000 }),
  RABBITMQ_PUBLICACAO_TIMEOUT_MS: Type.Integer({
    minimum: 100,
    maximum: 120_000,
    default: 5_000,
  }),
});

type Ambiente = Static<typeof EsquemaAmbiente>;

export type NivelLog = (typeof NIVEIS_LOG)[number];
export type ProvedorArmazenamento = (typeof PROVEDORES_ARMAZENAMENTO)[number];
export type ProvedorPagamento = (typeof PROVEDORES_PAGAMENTO)[number];
export type ProvedorProfissional = (typeof PROVEDORES_PROFISSIONAL)[number];

export interface ConfigBanco {
  host: string;
  porta: number;
  usuario: string;
  senha: string;
  nome: string;
  schema: string;
  poolMaximo: number;
  timeoutMs: number;
}

export interface ConfigResiliencia {
  cacheTtlMs: number;
  cadastroTimeoutMs: number;
  circuitoLimiteFalhas: number;
  circuitoEsperaMs: number;
}

export interface ConfigIntegracoes {
  armazenamento: ProvedorArmazenamento;
  diretorioLocal: string;
  pagamento: ProvedorPagamento;
  profissionais: ProvedorProfissional;
}

export interface ConfigRecomendacao {
  decoradores: NomeDecorador[];
  cacheTtlMs: number;
  cacheMaximo: number;
}

export interface ConfigMensageria {
  host: string;
  porta: number;
  usuario: string;
  senha: string;
  vhost: string;
  reconexaoMs: number;
  publicacaoTimeoutMs: number;
}

export interface ConfigRastreamento {
  ativo: boolean;
  endpointOtlp: string;
  amostragem: number;
}

export interface ConfigPrecisao {
  amostraProfissionais: number;
  amostraProjetos: number;
}

export interface Config {
  ambiente: (typeof AMBIENTES)[number];
  servidor: { host: string; porta: number };
  log: { nivel: NivelLog };
  rastreamento: ConfigRastreamento;
  precisao: ConfigPrecisao;
  banco: ConfigBanco;
  resiliencia: ConfigResiliencia;
  convites: { varreduraMs: number };
  integracoes: ConfigIntegracoes;
  recomendacao: ConfigRecomendacao;
  mensageria: ConfigMensageria;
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

export function carregarConfig(variaveis: NodeJS.ProcessEnv = process.env): Config {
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

  return mapearConfig(convertido);
}

function mapearConfig(ambiente: Ambiente): Config {
  return {
    ambiente: ambiente.NODE_ENV,
    servidor: { host: ambiente.HOST, porta: ambiente.PORT },
    log: { nivel: ambiente.LOG_LEVEL },
    rastreamento: {
      ativo: ambiente.RASTREAMENTO_ATIVO,
      endpointOtlp: ambiente.OTEL_EXPORTER_OTLP_ENDPOINT,
      amostragem: ambiente.RASTREAMENTO_AMOSTRAGEM,
    },
    precisao: {
      amostraProfissionais: ambiente.PRECISAO_AMOSTRA_PROFISSIONAIS,
      amostraProjetos: ambiente.PRECISAO_AMOSTRA_PROJETOS,
    },
    banco: {
      host: ambiente.DB_HOST,
      porta: ambiente.DB_PORT,
      usuario: ambiente.DB_USER,
      senha: ambiente.DB_PASSWORD,
      nome: ambiente.DB_NAME,
      schema: ambiente.DB_SCHEMA,
      poolMaximo: ambiente.DB_POOL_MAX,
      timeoutMs: ambiente.DB_TIMEOUT_MS,
    },
    resiliencia: {
      cacheTtlMs: ambiente.CACHE_TTL_MS,
      cadastroTimeoutMs: ambiente.CADASTRO_TIMEOUT_MS,
      circuitoLimiteFalhas: ambiente.CIRCUITO_LIMITE_FALHAS,
      circuitoEsperaMs: ambiente.CIRCUITO_ESPERA_MS,
    },
    convites: { varreduraMs: ambiente.CONVITES_VARREDURA_MS },
    integracoes: {
      armazenamento: ambiente.ARMAZENAMENTO_PROVEDOR,
      diretorioLocal: ambiente.ARMAZENAMENTO_LOCAL_DIR,
      pagamento: ambiente.PAGAMENTO_PROVEDOR,
      profissionais: ambiente.PROFISSIONAIS_PROVEDOR,
    },
    recomendacao: {
      decoradores: ambiente.DECORADORES.split(',').filter(Boolean) as NomeDecorador[],
      cacheTtlMs: ambiente.CACHE_RECOMENDACOES_TTL_MS,
      cacheMaximo: ambiente.CACHE_RECOMENDACOES_MAXIMO,
    },
    mensageria: {
      host: ambiente.RABBITMQ_HOST,
      porta: ambiente.RABBITMQ_PORT,
      usuario: ambiente.RABBITMQ_USER,
      senha: ambiente.RABBITMQ_PASSWORD,
      vhost: ambiente.RABBITMQ_VHOST,
      reconexaoMs: ambiente.RABBITMQ_RECONEXAO_MS,
      publicacaoTimeoutMs: ambiente.RABBITMQ_PUBLICACAO_TIMEOUT_MS,
    },
  };
}
