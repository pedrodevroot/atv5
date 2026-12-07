import Type, { type Static } from 'typebox';
import { esquemaEnvelope, type Envelope } from './mensageria.js';

export const EXCHANGE_GOVERNANCA = 'cinebridge.governanca';
export const TIPO_CONFIGURACAO_ALTERADA = 'CONFIGURACAO_ALTERADA';
export const ESTRATEGIA_DO_TIPO = 'recomendador-do-tipo';

export function chaveConfiguracao(servico: string): string {
  return `configuracao.${servico}`;
}

export function filaGovernanca(servico: string, hospedeiro: string, pid: number): string {
  return `governanca.${servico}.${hospedeiro}.${pid}`;
}

export const EsquemaConfiguracaoDinamica = Type.Object({
  revisao: Type.Integer({ minimum: 1 }),
  estrategiaPrincipal: Type.Union([Type.String({ minLength: 1, maxLength: 64 }), Type.Null()]),
  cache: Type.Object({
    ttlMs: Type.Integer({ minimum: 1_000, maximum: 86_400_000 }),
    maximo: Type.Integer({ minimum: 1, maximum: 100_000 }),
  }),
  rastreamento: Type.Object({ amostragem: Type.Number({ minimum: 0, maximum: 1 }) }),
  regra: Type.String({ minLength: 1, maxLength: 64 }),
  motivo: Type.String({ minLength: 1, maxLength: 500 }),
});

export type ConfiguracaoDinamica = Static<typeof EsquemaConfiguracaoDinamica>;

export const EsquemaConfiguracaoAlterada = esquemaEnvelope(
  Type.Literal(TIPO_CONFIGURACAO_ALTERADA),
  EsquemaConfiguracaoDinamica,
);

export type ConfiguracaoAlterada = Envelope<
  typeof TIPO_CONFIGURACAO_ALTERADA,
  ConfiguracaoDinamica
>;
