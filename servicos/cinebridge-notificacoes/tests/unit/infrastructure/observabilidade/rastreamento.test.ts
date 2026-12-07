import {
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  TraceFlags,
  context,
  propagation,
  trace,
} from '@opentelemetry/api';
import { SamplingDecision } from '@opentelemetry/sdk-trace-base';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AmostradorAjustavel,
  executarComSpan,
  iniciarRastreamento,
  limitarRazao,
  registrarFalha,
} from '../../../../src/infrastructure/observabilidade/rastreamento.js';
import {
  SPAN_ID_REMOTO,
  TRACEPARENT_AMOSTRADO,
  TRACE_ID_REMOTO,
  iniciarRastreamentoEmMemoria,
  type RastreamentoEmMemoria,
} from './apoio-rastreamento.js';

function contextoRemoto(traceparent: string) {
  return propagation.extract(ROOT_CONTEXT, { traceparent });
}

describe('iniciarRastreamento', () => {
  let ativo: RastreamentoEmMemoria | undefined;

  afterEach(async () => {
    await ativo?.rastreamento.encerrar();
    ativo = undefined;
  });

  it('cria spans com tipo, atributos e o recurso do serviço', async () => {
    ativo = iniciarRastreamentoEmMemoria();

    const resultado = await executarComSpan(
      'recomendar similaridade',
      { estrategia: 's' },
      async () =>
        executarComSpan('interno', {}, async (filho) => filho.spanContext().traceId, {
          tipo: SpanKind.CLIENT,
        }),
    );

    const [filho, pai] = ativo.exportador.getFinishedSpans();
    expect(pai?.name).toBe('recomendar similaridade');
    expect(pai?.kind).toBe(SpanKind.INTERNAL);
    expect(pai?.attributes).toEqual({ estrategia: 's' });
    expect(pai?.resource.attributes['service.name']).toBe('cinebridge-teste');
    expect(filho?.kind).toBe(SpanKind.CLIENT);
    expect(filho?.parentSpanContext?.spanId).toBe(pai?.spanContext().spanId);
    expect(resultado).toBe(pai?.spanContext().traceId);
  });

  it('registra a exceção, marca erro e propaga a falha', async () => {
    ativo = iniciarRastreamentoEmMemoria();

    await expect(
      executarComSpan('quebra', {}, async () => {
        throw new Error('falhou');
      }),
    ).rejects.toThrow('falhou');

    const [span] = ativo.exportador.getFinishedSpans();
    expect(span?.status).toEqual({ code: SpanStatusCode.ERROR, message: 'falhou' });
    expect(span?.events.map((evento) => evento.name)).toEqual(['exception']);
  });

  it('inicia um trace novo quando o span é raiz', async () => {
    ativo = iniciarRastreamentoEmMemoria();

    await executarComSpan('pai', {}, async () =>
      executarComSpan('raiz', {}, async () => undefined, { raiz: true }),
    );

    const [raiz, pai] = ativo.exportador.getFinishedSpans();
    expect(raiz?.parentSpanContext).toBeUndefined();
    expect(raiz?.spanContext().traceId).not.toBe(pai?.spanContext().traceId);
  });

  it('com razão 0 não amostra raiz, mas respeita o pai amostrado', async () => {
    ativo = iniciarRastreamentoEmMemoria(0);

    await executarComSpan('sem-pai', {}, async () => undefined);
    await context.with(contextoRemoto(TRACEPARENT_AMOSTRADO), () =>
      executarComSpan('com-pai', {}, async () => undefined),
    );

    const spans = ativo.exportador.getFinishedSpans();
    expect(spans.map((span) => span.name)).toEqual(['com-pai']);
    expect(spans[0]?.spanContext().traceId).toBe(TRACE_ID_REMOTO);
    expect(spans[0]?.parentSpanContext?.spanId).toBe(SPAN_ID_REMOTO);
    expect(ativo.rastreamento.amostrador.razao).toBe(0);
  });

  it('passa a amostrar quando a razão é ajustada em execução', async () => {
    ativo = iniciarRastreamentoEmMemoria(0);

    await executarComSpan('antes', {}, async () => undefined);
    ativo.rastreamento.amostrador.definirRazao(1);
    await executarComSpan('depois', {}, async () => undefined);

    expect(ativo.exportador.getFinishedSpans().map((span) => span.name)).toEqual(['depois']);
  });

  it('não registra provedor quando está desligado', async () => {
    const rastreamento = iniciarRastreamento({
      servico: 'cinebridge-teste',
      endpointOtlp: 'http://127.0.0.1:4318',
      amostragem: 0.5,
      ativo: false,
    });

    const gravando = await executarComSpan('x', {}, async (span) => span.isRecording());

    expect(gravando).toBe(false);
    expect(rastreamento.amostrador.razao).toBe(0.5);
    await expect(rastreamento.encerrar()).resolves.toBeUndefined();
  });

  it('usa o exportador OTLP por padrão e encerra uma vez só', async () => {
    const rastreamento = iniciarRastreamento({
      servico: 'cinebridge-teste',
      endpointOtlp: 'http://127.0.0.1:1',
      amostragem: 1,
      ativo: true,
    });

    const primeiro = rastreamento.encerrar();
    const segundo = rastreamento.encerrar();

    expect(segundo).toBe(primeiro);
    await primeiro;
    expect(trace.getActiveSpan()).toBeUndefined();
  });
});

describe('AmostradorAjustavel', () => {
  it('delega ao amostrador por razão e se descreve', () => {
    const amostrador = new AmostradorAjustavel(0);

    expect(amostrador.shouldSample(ROOT_CONTEXT, TRACE_ID_REMOTO).decision).toBe(
      SamplingDecision.NOT_RECORD,
    );
    amostrador.definirRazao(1);
    expect(amostrador.shouldSample(ROOT_CONTEXT, TRACE_ID_REMOTO).decision).toBe(
      SamplingDecision.RECORD_AND_SAMPLED,
    );
    expect(amostrador.toString()).toBe('AmostradorAjustavel{1}');
  });

  it('limita a razão entre 0 e 1', () => {
    expect(limitarRazao(-1)).toBe(0);
    expect(limitarRazao(2)).toBe(1);
    expect(limitarRazao(0.25)).toBe(0.25);
    expect(limitarRazao(Number.NaN)).toBe(1);
    expect(new AmostradorAjustavel(5).razao).toBe(1);
  });
});

describe('registrarFalha', () => {
  it('marca erro também quando o motivo não é um Error', () => {
    const estados: unknown[] = [];
    const span = trace.wrapSpanContext({
      traceId: TRACE_ID_REMOTO,
      spanId: SPAN_ID_REMOTO,
      traceFlags: TraceFlags.SAMPLED,
    });
    const espiao = Object.assign(Object.create(span) as typeof span, {
      setStatus(status: unknown) {
        estados.push(status);
        return espiao;
      },
    });

    registrarFalha(espiao, 'motivo');

    expect(estados).toEqual([{ code: SpanStatusCode.ERROR, message: 'motivo' }]);
  });
});
