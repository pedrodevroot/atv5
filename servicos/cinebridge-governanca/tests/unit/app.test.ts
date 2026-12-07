import { describe, expect, it } from 'vitest';
import { construirApp } from '../../src/app.js';
import { ConsultarSaude } from '../../src/application/consultar-saude.js';
import type { EntradaAuditoria } from '../../src/application/ports/registro-auditoria.js';
import { MetricasGovernanca } from '../../src/infrastructure/metricas/metricas-governanca.js';
import { criarMetricas } from '../../src/infrastructure/observabilidade/metricas.js';

const ENTRADA: EntradaAuditoria = {
  timestamp: '2026-12-06T12:00:00.000Z',
  regra: 'latencia-recomendador',
  acao: 'alternar-estrategia',
  motivo: 'teste',
  medicao: { valor: 2.31, limite: 2, janela: '5m', amostras: 20 },
  antes: { estrategiaPrincipal: null },
  depois: { estrategiaPrincipal: 'regras-orcamento' },
  revisao: 1,
  traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
};

function criarApp(opcoes: { disponivel?: boolean; entradas?: EntradaAuditoria[] | Error } = {}) {
  const metricas = criarMetricas({ servico: 'cinebridge-governanca' });
  new MetricasGovernanca(metricas).definirRevisao(1);
  const limites: number[] = [];
  const disponivel = opcoes.disponivel ?? true;
  const app = construirApp({
    consultarSaude: new ConsultarSaude([
      { nome: 'rabbitmq', verificar: () => Promise.resolve(disponivel) },
      { nome: 'prometheus', verificar: () => Promise.resolve(true) },
      { nome: 'docker', verificar: () => Promise.resolve(true) },
    ]),
    auditoria: {
      listar: async (limite) => {
        limites.push(limite);
        if (opcoes.entradas instanceof Error) {
          throw opcoes.entradas;
        }
        return opcoes.entradas ?? [];
      },
    },
    metricas,
  });
  return { app, limites };
}

describe('GET /health', () => {
  it('responde 200 com as três dependências disponíveis', async () => {
    const { app } = criarApp();
    const resposta = await app.inject({ method: 'GET', url: '/health' });
    expect(resposta.statusCode).toBe(200);
    expect(resposta.json()).toMatchObject({
      status: 'ok',
      dependencias: { rabbitmq: 'disponivel', prometheus: 'disponivel', docker: 'disponivel' },
    });
    await app.close();
  });

  it('responde 503 degradado quando uma dependência cai', async () => {
    const { app } = criarApp({ disponivel: false });
    const resposta = await app.inject({ method: 'GET', url: '/health' });
    expect(resposta.statusCode).toBe(503);
    expect(resposta.json()).toMatchObject({ status: 'degradado' });
    await app.close();
  });
});

describe('GET /metrics', () => {
  it('expõe as métricas comuns e as da governança, sem contar /health', async () => {
    const { app } = criarApp();
    await app.inject({ method: 'GET', url: '/health' });
    await app.inject({ method: 'GET', url: '/auditoria' });
    const resposta = await app.inject({ method: 'GET', url: '/metrics' });
    expect(resposta.statusCode).toBe(200);
    expect(resposta.headers['content-type']).toContain('text/plain');
    expect(resposta.body).toContain('nodejs_heap_size_used_bytes');
    expect(resposta.body).toContain('cinebridge_governanca_configuracao_revisao');
    expect(resposta.body).toContain('rota="/auditoria"');
    expect(resposta.body).not.toContain('rota="/health"');
    await app.close();
  });
});

describe('GET /auditoria', () => {
  it('devolve lista vazia sem ações', async () => {
    const { app, limites } = criarApp();
    const resposta = await app.inject({ method: 'GET', url: '/auditoria' });
    expect(resposta.statusCode).toBe(200);
    expect(resposta.json()).toEqual({ entradas: [] });
    expect(limites).toEqual([50]);
    await app.close();
  });

  it('devolve as entradas com o limite pedido', async () => {
    const { app, limites } = criarApp({ entradas: [ENTRADA] });
    const resposta = await app.inject({ method: 'GET', url: '/auditoria?limite=5' });
    expect(resposta.json()).toEqual({ entradas: [ENTRADA] });
    expect(limites).toEqual([5]);
    await app.close();
  });

  it('recusa limite inválido com 400', async () => {
    const { app } = criarApp();
    const resposta = await app.inject({ method: 'GET', url: '/auditoria?limite=0' });
    expect(resposta.statusCode).toBe(400);
    expect(resposta.json()).toMatchObject({ codigo: 'REQUISICAO_INVALIDA' });
    await app.close();
  });

  it('responde 500 se a leitura falhar', async () => {
    const { app } = criarApp({ entradas: new Error('disco') });
    const resposta = await app.inject({ method: 'GET', url: '/auditoria' });
    expect(resposta.statusCode).toBe(500);
    expect(resposta.json()).toEqual({
      codigo: 'ERRO_INTERNO',
      mensagem: 'Erro inesperado no cinebridge-governanca.',
    });
    await app.close();
  });
});
