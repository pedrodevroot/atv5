import {
  SpanKind,
  SpanStatusCode,
  context,
  propagation,
  trace,
  type Span,
} from '@opentelemetry/api';
import {
  ATTR_HTTP_REQUEST_METHOD,
  ATTR_HTTP_RESPONSE_STATUS_CODE,
  ATTR_HTTP_ROUTE,
  ATTR_URL_PATH,
} from '@opentelemetry/semantic-conventions';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ROTA_METRICAS, rotaDaRequisicao } from './metricas-http.js';
import { rastreador } from './rastreamento.js';

export interface OpcoesRastreamentoHttp {
  readonly rotasIgnoradas: readonly string[];
}

export const STATUS_ERRO_SERVIDOR = 500;

export function caminhoDaUrl(url: string): string {
  const inicioConsulta = url.indexOf('?');
  return inicioConsulta < 0 ? url : url.slice(0, inicioConsulta);
}

export function registrarRastreamentoHttp(
  app: FastifyInstance,
  opcoes: OpcoesRastreamentoHttp,
): void {
  const ignoradas = new Set([...opcoes.rotasIgnoradas, ROTA_METRICAS]);
  const spans = new WeakMap<FastifyRequest, Span>();

  app.addHook('onRequest', (requisicao, _resposta, concluir) => {
    const rota = rotaDaRequisicao(requisicao);
    if (ignoradas.has(rota)) {
      concluir();
      return;
    }
    const pai = propagation.extract(context.active(), requisicao.headers);
    const span = rastreador().startSpan(
      `${requisicao.method} ${rota}`,
      {
        kind: SpanKind.SERVER,
        attributes: {
          [ATTR_HTTP_REQUEST_METHOD]: requisicao.method,
          [ATTR_HTTP_ROUTE]: rota,
          [ATTR_URL_PATH]: caminhoDaUrl(requisicao.url),
        },
      },
      pai,
    );
    spans.set(requisicao, span);
    context.with(trace.setSpan(pai, span), concluir);
  });

  app.addHook('onError', (requisicao, _resposta, erro, concluir) => {
    spans.get(requisicao)?.recordException(erro);
    concluir();
  });

  app.addHook('onResponse', (requisicao, resposta, concluir) => {
    const span = spans.get(requisicao);
    if (span) {
      spans.delete(requisicao);
      span.setAttribute(ATTR_HTTP_RESPONSE_STATUS_CODE, resposta.statusCode);
      if (resposta.statusCode >= STATUS_ERRO_SERVIDOR) {
        span.setStatus({ code: SpanStatusCode.ERROR });
      }
      span.end();
    }
    concluir();
  });
}
