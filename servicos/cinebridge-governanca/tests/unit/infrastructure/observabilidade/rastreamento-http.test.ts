import { SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  caminhoDaUrl,
  registrarRastreamentoHttp,
} from '../../../../src/infrastructure/observabilidade/rastreamento-http.js';
import {
  SPAN_ID_REMOTO,
  TRACEPARENT_AMOSTRADO,
  TRACE_ID_REMOTO,
  iniciarRastreamentoEmMemoria,
  type RastreamentoEmMemoria,
} from './apoio-rastreamento.js';

function criarApp() {
  const app = Fastify({ logger: false }).withTypeProvider<TypeBoxTypeProvider>();
  registrarRastreamentoHttp(app, { rotasIgnoradas: ['/health'] });
  app.get('/health', async () => ({ traceId: trace.getActiveSpan()?.spanContext().traceId }));
  app.get('/metrics', async () => 'ok');
  app.get('/projetos/:id', async () => {
    await new Promise((resolver) => setImmediate(resolver));
    return { traceId: trace.getActiveSpan()?.spanContext().traceId };
  });
  app.get('/falha', async () => {
    throw new Error('quebrou');
  });
  app.get('/invalida', async (_requisicao, resposta) => resposta.code(400).send({ erro: 'x' }));
  return app;
}

describe('registrarRastreamentoHttp', () => {
  let ativo: RastreamentoEmMemoria;

  beforeEach(() => {
    ativo = iniciarRastreamentoEmMemoria();
  });

  afterEach(async () => {
    await ativo.rastreamento.encerrar();
  });

  it('cria o span SERVER filho do traceparent recebido e o mantém ativo no handler', async () => {
    const app = criarApp();

    const resposta = await app.inject({
      method: 'GET',
      url: '/projetos/42?detalhe=1',
      headers: { traceparent: TRACEPARENT_AMOSTRADO },
    });

    const [span] = ativo.exportador.getFinishedSpans();
    expect(resposta.json()).toEqual({ traceId: TRACE_ID_REMOTO });
    expect(span?.name).toBe('GET /projetos/:id');
    expect(span?.kind).toBe(SpanKind.SERVER);
    expect(span?.spanContext().traceId).toBe(TRACE_ID_REMOTO);
    expect(span?.parentSpanContext?.spanId).toBe(SPAN_ID_REMOTO);
    expect(span?.attributes).toEqual({
      'http.request.method': 'GET',
      'http.route': '/projetos/:id',
      'url.path': '/projetos/42',
      'http.response.status_code': 200,
    });
    expect(span?.status.code).toBe(SpanStatusCode.UNSET);
    await app.close();
  });

  it('inicia um trace novo sem traceparent', async () => {
    const app = criarApp();

    const resposta = await app.inject({ method: 'GET', url: '/projetos/1' });

    const [span] = ativo.exportador.getFinishedSpans();
    expect(span?.parentSpanContext).toBeUndefined();
    expect(resposta.json()).toEqual({ traceId: span?.spanContext().traceId });
    await app.close();
  });

  it('não cria span para /health e /metrics', async () => {
    const app = criarApp();

    const saude = await app.inject({ method: 'GET', url: '/health' });
    await app.inject({ method: 'GET', url: '/metrics' });

    expect(saude.json()).toEqual({});
    expect(ativo.exportador.getFinishedSpans()).toEqual([]);
    await app.close();
  });

  it('marca erro em 5xx com a exceção registrada e não marca 4xx', async () => {
    const app = criarApp();

    await app.inject({ method: 'GET', url: '/falha' });
    await app.inject({ method: 'GET', url: '/invalida' });
    await app.inject({ method: 'GET', url: '/nao-existe' });

    const [falha, invalida, inexistente] = ativo.exportador.getFinishedSpans();
    expect(falha?.status.code).toBe(SpanStatusCode.ERROR);
    expect(falha?.events.map((evento) => evento.name)).toEqual(['exception']);
    expect(invalida?.status.code).toBe(SpanStatusCode.UNSET);
    expect(invalida?.attributes['http.response.status_code']).toBe(400);
    expect(inexistente?.name).toBe('GET nao_encontrada');
    await app.close();
  });
});

describe('caminhoDaUrl', () => {
  it('remove a query string', () => {
    expect(caminhoDaUrl('/a/b?c=1&d=2')).toBe('/a/b');
    expect(caminhoDaUrl('/a')).toBe('/a');
  });
});
