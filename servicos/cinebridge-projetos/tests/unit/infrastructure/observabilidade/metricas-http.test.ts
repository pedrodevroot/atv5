import { Readable } from 'node:stream';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import {
  ROTA_NAO_ENCONTRADA,
  registrarMetricasHttp,
  tamanhoCabecalho,
} from '../../../../src/infrastructure/observabilidade/metricas-http.js';
import { criarMetricas } from '../../../../src/infrastructure/observabilidade/metricas.js';
import { valorMetrica as valor } from './apoio-metricas.js';

function criarApp(obterTexto?: () => Promise<string>) {
  const metricas = criarMetricas({ servico: 'cinebridge-teste' });
  const app = Fastify({ logger: false }).withTypeProvider<TypeBoxTypeProvider>();
  registrarMetricasHttp(app, metricas, {
    rotasIgnoradas: ['/health'],
    ...(obterTexto === undefined ? {} : { obterTexto }),
  });
  app.get('/health', async () => ({ status: 'ok' }));
  app.get('/x/:id', async () => ({ ok: true }));
  app.post('/x', async (requisicao) => ({ recebido: requisicao.body }));
  app.get('/buffer', async (_requisicao, resposta) => resposta.send(Buffer.from('abcdef')));
  app.get('/fluxo', async (_requisicao, resposta) =>
    resposta.header('content-length', '3').send(Readable.from(['abc'])),
  );
  app.get('/fluxo-sem-tamanho', async (_requisicao, resposta) =>
    resposta.send(Readable.from(['abc'])),
  );
  app.get('/falha', async () => {
    throw new Error('quebrou');
  });
  return { app, metricas };
}

describe('registrarMetricasHttp', () => {
  it('expõe /metrics no formato do Prometheus com as famílias do serviço', async () => {
    const { app, metricas } = criarApp();

    const resposta = await app.inject({ method: 'GET', url: '/metrics' });

    expect(resposta.statusCode).toBe(200);
    expect(resposta.headers['content-type']).toBe(metricas.registro.contentType);
    expect(resposta.body).toContain('# TYPE cinebridge_http_requisicoes_total counter');
    expect(resposta.body).toContain('# TYPE nodejs_heap_size_used_bytes gauge');
    await app.close();
  });

  it('conta a requisição pela rota parametrizada, com duração e tamanhos', async () => {
    const { app, metricas } = criarApp();

    await app.inject({ method: 'GET', url: '/x/123' });
    await app.inject({ method: 'GET', url: '/x/456' });
    await app.inject({ method: 'POST', url: '/x', payload: { nome: 'filme' } });

    expect(
      await valor(metricas, 'cinebridge_http_requisicoes_total', {
        metodo: 'GET',
        rota: '/x/:id',
        status: '200',
      }),
    ).toBe(2);
    expect(
      await valor(
        metricas,
        'cinebridge_http_requisicao_duracao_segundos',
        { metodo: 'GET', rota: '/x/:id', status: '200' },
        'cinebridge_http_requisicao_duracao_segundos_count',
      ),
    ).toBe(2);
    expect(
      await valor(
        metricas,
        'cinebridge_http_requisicao_tamanho_bytes',
        { metodo: 'POST', rota: '/x' },
        'cinebridge_http_requisicao_tamanho_bytes_sum',
      ),
    ).toBe(16);
    expect(
      await valor(
        metricas,
        'cinebridge_http_resposta_tamanho_bytes',
        { metodo: 'GET', rota: '/x/:id', status: '200' },
        'cinebridge_http_resposta_tamanho_bytes_sum',
      ),
    ).toBe(22);
    await app.close();
  });

  it('não conta /health nem /metrics', async () => {
    const { app, metricas } = criarApp();

    await app.inject({ method: 'GET', url: '/health' });
    await app.inject({ method: 'GET', url: '/metrics' });

    const dados = await metricas.registro
      .getSingleMetric('cinebridge_http_requisicoes_total')
      ?.get();
    expect(dados?.values).toEqual([]);
    await app.close();
  });

  it('conta rota inexistente como nao_encontrada e erro como status 500', async () => {
    const { app, metricas } = criarApp();

    await app.inject({ method: 'GET', url: '/inexistente/1' });
    await app.inject({ method: 'GET', url: '/falha' });

    expect(
      await valor(metricas, 'cinebridge_http_requisicoes_total', {
        rota: ROTA_NAO_ENCONTRADA,
        status: '404',
      }),
    ).toBe(1);
    expect(
      await valor(metricas, 'cinebridge_http_requisicoes_total', { rota: '/falha', status: '500' }),
    ).toBe(1);
    await app.close();
  });

  it('mede o payload de Buffer, de fluxo com content-length e de fluxo sem tamanho', async () => {
    const { app, metricas } = criarApp();

    await app.inject({ method: 'GET', url: '/buffer' });
    await app.inject({ method: 'GET', url: '/fluxo' });
    await app.inject({ method: 'GET', url: '/fluxo-sem-tamanho' });

    const somaResposta = (rota: string) =>
      valor(
        metricas,
        'cinebridge_http_resposta_tamanho_bytes',
        { rota },
        'cinebridge_http_resposta_tamanho_bytes_sum',
      );
    expect(await somaResposta('/buffer')).toBe(6);
    expect(await somaResposta('/fluxo')).toBe(3);
    expect(await somaResposta('/fluxo-sem-tamanho')).toBe(0);
    await app.close();
  });

  it('usa obterTexto quando informado', async () => {
    const { app } = criarApp(async () => 'texto_agregado 1\n');

    const resposta = await app.inject({ method: 'GET', url: '/metrics' });

    expect(resposta.body).toBe('texto_agregado 1\n');
    await app.close();
  });
});

describe('tamanhoCabecalho', () => {
  it('converte o cabeçalho e devolve 0 quando ausente ou inválido', () => {
    expect(tamanhoCabecalho('42')).toBe(42);
    expect(tamanhoCabecalho(['7', '9'])).toBe(7);
    expect(tamanhoCabecalho(12)).toBe(12);
    expect(tamanhoCabecalho(undefined)).toBe(0);
    expect(tamanhoCabecalho('abc')).toBe(0);
    expect(tamanhoCabecalho('-5')).toBe(0);
  });
});
