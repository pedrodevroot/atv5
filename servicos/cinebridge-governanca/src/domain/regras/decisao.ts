import type { AlteracaoConfiguracao } from '../estado-governanca.js';

export const REGRAS = {
  LATENCIA: 'latencia-recomendador',
  CACHE: 'cache-recomendacoes',
  ESCALA: 'escala-horizontal',
  VOLUMES: 'volume-dados',
} as const;

export type Regra = (typeof REGRAS)[keyof typeof REGRAS];

export const ACOES = [
  'alternar-estrategia',
  'aumentar-ttl-cache',
  'aumentar-capacidade-cache',
  'reduzir-ttl-cache',
  'criar-replica',
  'remover-replicas',
  'rotacionar-logs',
  'reduzir-amostragem-traces',
] as const;

export type Acao = (typeof ACOES)[number];

export type ResultadoAvaliacao = 'acionada' | 'nao_acionada' | 'sem_dados' | 'erro';

export type Medicao = Readonly<Record<string, number | string>>;

export interface DecisaoIgnorar {
  readonly tipo: 'ignorar';
  readonly resultado: 'nao_acionada' | 'sem_dados';
  readonly motivo: string;
  readonly relevante: boolean;
}

export interface DecisaoAgir {
  readonly tipo: 'agir';
  readonly acao: Acao;
  readonly motivo: string;
  readonly descricao: string;
  readonly medicao: Medicao;
  readonly antes: Readonly<Record<string, unknown>>;
  readonly depois: Readonly<Record<string, unknown>>;
  readonly alteracao?: AlteracaoConfiguracao;
}

export type Decisao = DecisaoIgnorar | DecisaoAgir;

export function semDados(motivo: string): DecisaoIgnorar {
  return { tipo: 'ignorar', resultado: 'sem_dados', motivo, relevante: false };
}

export function naoAcionada(motivo: string, relevante = false): DecisaoIgnorar {
  return { tipo: 'ignorar', resultado: 'nao_acionada', motivo, relevante };
}

export function valido(valor: number | undefined): valor is number {
  return valor !== undefined && Number.isFinite(valor);
}

export function formatarNumero(valor: number): string {
  return Number(valor.toFixed(3)).toString().replace('.', ',');
}
