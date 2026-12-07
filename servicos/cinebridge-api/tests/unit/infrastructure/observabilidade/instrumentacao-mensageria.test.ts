import { SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FILA_RESPOSTA_RPC,
  criarInstrumentacaoMensageria,
  normalizarDestino,
  resultadoConsumo,
} from '../../../../src/infrastructure/observabilidade/instrumentacao-mensageria.js';
import { criarMetricas } from '../../../../src/infrastructure/observabilidade/metricas.js';
import { valorMetrica as valor } from './apoio-metricas.js';
import { executarComSpan } from '../../../../src/infrastructure/observabilidade/rastreamento.js';
import { iniciarRastreamentoEmMemoria, type RastreamentoEmMemoria } from './apoio-rastreamento.js';

const TRACEPARENT = /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/;

describe('criarInstrumentacaoMensageria', () => {
  let ativo: RastreamentoEmMemoria;
  let metricas: ReturnType<typeof criarMetricas>;

  beforeEach(() => {
    ativo = iniciarRastreamentoEmMemoria();
    metricas = criarMetricas({ servico: 'cinebridge-teste' });
  });

  afterEach(async () => {
    await ativo.rastreamento.encerrar();
  });

  it('publicar e consumir com os headers produz CONSUMER filho do PRODUCER no mesmo trace', async () => {
    const instrumentacao = criarInstrumentacaoMensageria(metricas);
    const headers: Record<string, unknown> = { existente: 'x' };

    const traceRequisicao = await executarComSpan('POST /projetos', {}, async (span) => {
      await instrumentacao.aoPublicar('eventos-projetos', 'PROJETO_CRIADO', headers, async () => {
        expect(trace.getActiveSpan()?.spanContext().traceId).toBe(span.spanContext().traceId);
      });
      return span.spanContext().traceId;
    });
    const dentroDoConsumo = await instrumentacao.aoConsumir(
      'eventos-projetos',
      headers,
      async () => trace.getActiveSpan()?.spanContext().traceId,
    );

    expect(headers.existente).toBe('x');
    expect(headers.traceparent).toMatch(TRACEPARENT);
    const spans = ativo.exportador.getFinishedSpans();
    const produtor = spans.find((span) => span.kind === SpanKind.PRODUCER);
    const consumidor = spans.find((span) => span.kind === SpanKind.CONSUMER);
    expect(produtor?.name).toBe('publicar eventos-projetos');
    expect(produtor?.attributes).toMatchObject({
      'messaging.system': 'rabbitmq',
      'messaging.destination.name': 'eventos-projetos',
      'cinebridge.mensagem.tipo': 'PROJETO_CRIADO',
    });
    expect(consumidor?.name).toBe('processar eventos-projetos');
    expect(consumidor?.parentSpanContext?.spanId).toBe(produtor?.spanContext().spanId);
    expect(consumidor?.spanContext().traceId).toBe(traceRequisicao);
    expect(produtor?.spanContext().traceId).toBe(traceRequisicao);
    expect(dentroDoConsumo).toBe(traceRequisicao);
    expect(consumidor?.attributes['cinebridge.mensagem.resultado']).toBe('ack');
    expect(
      await valor(metricas, 'cinebridge_mensagens_publicadas_total', {
        destino: 'eventos-projetos',
        tipo: 'PROJETO_CRIADO',
        resultado: 'confirmada',
      }),
    ).toBe(1);
    expect(
      await valor(metricas, 'cinebridge_mensagens_consumidas_total', {
        fila: 'eventos-projetos',
        resultado: 'ack',
      }),
    ).toBe(1);
    expect(
      await valor(
        metricas,
        'cinebridge_mensagem_processamento_segundos',
        { fila: 'eventos-projetos' },
        'cinebridge_mensagem_processamento_segundos_count',
      ),
    ).toBe(1);
  });

  it('conta a falha de publicação, marca erro e propaga', async () => {
    const instrumentacao = criarInstrumentacaoMensageria(metricas);

    await expect(
      instrumentacao.aoPublicar('fila-x', 'T', {}, async () => {
        throw new Error('nack do broker');
      }),
    ).rejects.toThrow('nack do broker');

    const [span] = ativo.exportador.getFinishedSpans();
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(
      await valor(metricas, 'cinebridge_mensagens_publicadas_total', { resultado: 'falha' }),
    ).toBe(1);
  });

  it('usa o resultado devolvido pelo processamento e marca erro no nack', async () => {
    const instrumentacao = criarInstrumentacaoMensageria(metricas);

    await instrumentacao.aoConsumir('f', undefined, async () => 'descartada' as const);
    await instrumentacao.aoConsumir('f', {}, async () => 'nack' as const);
    await instrumentacao.aoConsumir('f', {}, async () => 42);

    const [descartada, nack, numero] = ativo.exportador.getFinishedSpans();
    expect(descartada?.parentSpanContext).toBeUndefined();
    expect(descartada?.status.code).toBe(SpanStatusCode.UNSET);
    expect(nack?.status.code).toBe(SpanStatusCode.ERROR);
    expect(numero?.attributes['cinebridge.mensagem.resultado']).toBe('ack');
    for (const resultado of ['descartada', 'nack', 'ack']) {
      expect(
        await valor(metricas, 'cinebridge_mensagens_consumidas_total', { fila: 'f', resultado }),
      ).toBe(1);
    }
  });

  it('conta nack quando o processamento lança', async () => {
    const instrumentacao = criarInstrumentacaoMensageria(metricas);

    await expect(
      instrumentacao.aoConsumir('f', {}, async () => {
        throw new Error('observador falhou');
      }),
    ).rejects.toThrow('observador falhou');

    const [span] = ativo.exportador.getFinishedSpans();
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(span?.attributes['cinebridge.mensagem.resultado']).toBe('nack');
    expect(
      await valor(metricas, 'cinebridge_mensagens_consumidas_total', { resultado: 'nack' }),
    ).toBe(1);
  });

  it('lê o traceparent recebido como Buffer e normaliza a fila de resposta RPC', async () => {
    const instrumentacao = criarInstrumentacaoMensageria(metricas);
    const headers: Record<string, unknown> = {};
    await instrumentacao.aoPublicar(`${FILA_RESPOSTA_RPC}.abc`, 'RESPOSTA', headers, async () => 1);
    const traceparent = String(headers.traceparent);

    await instrumentacao.aoConsumir(
      `${FILA_RESPOSTA_RPC}.abc`,
      { traceparent: Buffer.from(traceparent), numero: 1 },
      async () => undefined,
    );

    const [produtor, consumidor] = ativo.exportador.getFinishedSpans();
    expect(produtor?.name).toBe(`publicar ${FILA_RESPOSTA_RPC}`);
    expect(consumidor?.name).toBe(`processar ${FILA_RESPOSTA_RPC}`);
    expect(consumidor?.parentSpanContext?.spanId).toBe(produtor?.spanContext().spanId);
    expect(
      await valor(metricas, 'cinebridge_mensagens_consumidas_total', { fila: FILA_RESPOSTA_RPC }),
    ).toBe(1);
  });
});

describe('utilitários da instrumentação', () => {
  it('normaliza só as filas de resposta RPC', () => {
    expect(normalizarDestino('consulta-profissionais.resposta.123')).toBe(FILA_RESPOSTA_RPC);
    expect(normalizarDestino('consulta-profissionais')).toBe('consulta-profissionais');
    expect(normalizarDestino('cinebridge.governanca')).toBe('cinebridge.governanca');
  });

  it('reconhece os resultados de consumo e usa ack como padrão', () => {
    expect(resultadoConsumo('nack')).toBe('nack');
    expect(resultadoConsumo('descartada')).toBe('descartada');
    expect(resultadoConsumo('outro')).toBe('ack');
    expect(resultadoConsumo(undefined)).toBe('ack');
  });
});
