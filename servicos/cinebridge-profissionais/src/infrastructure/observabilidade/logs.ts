import { isSpanContextValid, trace } from '@opentelemetry/api';
import type { LoggerOptions } from 'pino';

export interface OpcoesLogs {
  readonly servico: string;
  readonly nivel: string;
  readonly desenvolvimento: boolean;
}

export type ContextoCorrelacao =
  | { readonly correlacaoId: string; readonly traceId: string; readonly spanId: string }
  | { readonly correlacaoId: null };

export const CHAVE_MENSAGEM = 'mensagem';
export const CHAVE_NIVEL = 'nivel';
export const CHAVE_TIMESTAMP = 'timestamp';

export function contextoCorrelacao(): ContextoCorrelacao {
  const contexto = trace.getActiveSpan()?.spanContext();
  if (contexto === undefined || !isSpanContextValid(contexto)) {
    return { correlacaoId: null };
  }
  return { correlacaoId: contexto.traceId, traceId: contexto.traceId, spanId: contexto.spanId };
}

export function carimboTempo(): string {
  return `,"${CHAVE_TIMESTAMP}":"${new Date().toISOString()}"`;
}

export function criarOpcoesLogger(opcoes: OpcoesLogs): LoggerOptions {
  const base: LoggerOptions = {
    level: opcoes.nivel,
    messageKey: CHAVE_MENSAGEM,
    timestamp: carimboTempo,
    formatters: { level: (rotulo) => ({ [CHAVE_NIVEL]: rotulo }) },
    base: { servico: opcoes.servico },
    mixin: contextoCorrelacao,
  };
  if (!opcoes.desenvolvimento) {
    return base;
  }
  return {
    ...base,
    transport: {
      target: 'pino-pretty',
      options: {
        messageKey: CHAVE_MENSAGEM,
        levelKey: CHAVE_NIVEL,
        timestampKey: CHAVE_TIMESTAMP,
        translateTime: 'SYS:HH:MM:ss.l',
      },
    },
  };
}
