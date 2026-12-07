import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Metricas } from './metricas.js';

export const ROTA_METRICAS = '/metrics';
export const ROTA_NAO_ENCONTRADA = 'nao_encontrada';

export interface OpcoesMetricasHttp {
  readonly rotasIgnoradas: readonly string[];
  readonly obterTexto?: () => Promise<string>;
}

export function rotaDaRequisicao(requisicao: FastifyRequest): string {
  const rota = requisicao.routeOptions.url;
  return rota === undefined || rota === '' ? ROTA_NAO_ENCONTRADA : rota;
}

export function tamanhoCabecalho(valor: string | string[] | number | undefined): number {
  const texto = Array.isArray(valor) ? valor[0] : valor;
  const numero = Number(texto ?? 0);
  return Number.isFinite(numero) && numero >= 0 ? numero : 0;
}

export function tamanhoPayload(payload: unknown, resposta: FastifyReply): number {
  if (typeof payload === 'string') {
    return Buffer.byteLength(payload);
  }
  if (Buffer.isBuffer(payload)) {
    return payload.length;
  }
  return tamanhoCabecalho(resposta.getHeader('content-length'));
}

export function registrarMetricasHttp(
  app: FastifyInstance,
  metricas: Metricas,
  opcoes: OpcoesMetricasHttp,
): void {
  const ignoradas = new Set([...opcoes.rotasIgnoradas, ROTA_METRICAS]);
  const tamanhosResposta = new WeakMap<FastifyRequest, number>();
  const obterTexto = opcoes.obterTexto ?? (() => metricas.registro.metrics());

  app.addHook('onSend', async (requisicao, resposta, payload) => {
    if (!ignoradas.has(rotaDaRequisicao(requisicao))) {
      tamanhosResposta.set(requisicao, tamanhoPayload(payload, resposta));
    }
    return payload;
  });

  app.addHook('onResponse', async (requisicao, resposta) => {
    const rota = rotaDaRequisicao(requisicao);
    if (ignoradas.has(rota)) {
      return;
    }
    const metodo = requisicao.method;
    const status = String(resposta.statusCode);
    metricas.httpRequisicoes.inc({ metodo, rota, status });
    metricas.httpDuracao.observe({ metodo, rota, status }, resposta.elapsedTime / 1000);
    metricas.httpTamanhoRequisicao.observe(
      { metodo, rota },
      tamanhoCabecalho(requisicao.headers['content-length']),
    );
    metricas.httpTamanhoResposta.observe(
      { metodo, rota, status },
      tamanhosResposta.get(requisicao) ?? 0,
    );
  });

  app.get(ROTA_METRICAS, { logLevel: 'warn' }, async (_requisicao, resposta) => {
    const texto = await obterTexto();
    return resposta.header('content-type', metricas.registro.contentType).send(texto);
  });
}
