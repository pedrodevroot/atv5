import { isSpanContextValid } from '@opentelemetry/api';
import type { AtributosAcao, RastreadorAcoes } from '../../application/ports/rastreador-acoes.js';
import { executarComSpan } from '../observabilidade/rastreamento.js';

export class RastreadorAcoesOtel implements RastreadorAcoes {
  executar<T>(
    nome: string,
    atributos: AtributosAcao,
    acao: (traceId: string | undefined) => Promise<T>,
  ): Promise<T> {
    return executarComSpan(
      nome,
      atributos,
      (span) => {
        const contexto = span.spanContext();
        return acao(isSpanContextValid(contexto) ? contexto.traceId : undefined);
      },
      { raiz: true },
    );
  }
}
