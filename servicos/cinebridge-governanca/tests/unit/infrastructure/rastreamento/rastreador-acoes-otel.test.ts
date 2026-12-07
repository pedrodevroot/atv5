import { SpanKind } from '@opentelemetry/api';
import { describe, expect, it } from 'vitest';
import { RastreadorAcoesOtel } from '../../../../src/infrastructure/rastreamento/rastreador-acoes-otel.js';
import { executarComSpan } from '../../../../src/infrastructure/observabilidade/rastreamento.js';
import { iniciarRastreamentoEmMemoria } from '../observabilidade/apoio-rastreamento.js';

describe('RastreadorAcoesOtel', () => {
  it('cria o span raiz "governanca <regra>" e entrega o trace id', async () => {
    const { rastreamento, exportador } = iniciarRastreamentoEmMemoria();
    try {
      const rastreador = new RastreadorAcoesOtel();
      let traceId: string | undefined;
      await executarComSpan('pai', {}, () =>
        rastreador.executar('governanca cache-recomendacoes', { regra: 'cache' }, async (id) => {
          traceId = id;
        }),
      );
      const span = exportador
        .getFinishedSpans()
        .find((item) => item.name === 'governanca cache-recomendacoes');
      expect(span?.kind).toBe(SpanKind.INTERNAL);
      expect(span?.parentSpanContext).toBeUndefined();
      expect(span?.attributes).toEqual({ regra: 'cache' });
      expect(traceId).toBe(span?.spanContext().traceId);
    } finally {
      await rastreamento.encerrar();
    }
  });

  it('sem rastreamento ativo entrega undefined', async () => {
    await expect(
      new RastreadorAcoesOtel().executar('governanca x', {}, async (id) => id),
    ).resolves.toBeUndefined();
  });
});
