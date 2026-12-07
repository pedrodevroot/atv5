import { describe, expect, it } from 'vitest';
import { construirApp } from '../../src/app.js';
import { ConsultarSaude } from '../../src/application/consultar-saude.js';
import { criarMetricas } from '../../src/infrastructure/observabilidade/metricas.js';
import { ListarNotificacoes } from '../../src/application/listar-notificacoes.js';
import { RepositorioEmMemoria } from './fixtures/repositorio-em-memoria.js';

function criarApp(disponivel: boolean, comMetricas = false) {
  const saude = new ConsultarSaude([
    { nome: 'postgres', verificar: () => Promise.resolve(disponivel) },
  ]);
  return construirApp(
    {
      consultarSaude: saude,
      listarNotificacoes: new ListarNotificacoes(new RepositorioEmMemoria()),
    },
    comMetricas ? { metricas: criarMetricas({ servico: 'cinebridge-notificacoes' }) } : {},
  );
}

describe('GET /health', () => {
  it('responde 200 quando as dependências estão disponíveis', async () => {
    const app = criarApp(true);

    const resposta = await app.inject({ method: 'GET', url: '/health' });

    expect(resposta.statusCode).toBe(200);
    expect(resposta.json()).toMatchObject({
      status: 'ok',
      dependencias: { postgres: 'disponivel' },
    });
    await app.close();
  });

  it('responde 503 com status degradado quando uma dependência cai', async () => {
    const app = criarApp(false);

    const resposta = await app.inject({ method: 'GET', url: '/health' });

    expect(resposta.statusCode).toBe(503);
    expect(resposta.json()).toMatchObject({
      status: 'degradado',
      dependencias: { postgres: 'indisponivel' },
    });
    await app.close();
  });
});

describe('GET /metrics', () => {
  it('expõe as métricas HTTP sem contar /health nem /metrics', async () => {
    const app = criarApp(true, true);

    await app.inject({ method: 'GET', url: '/health' });
    await app.inject({ method: 'GET', url: '/rota-que-nao-existe' });
    const resposta = await app.inject({ method: 'GET', url: '/metrics' });

    expect(resposta.statusCode).toBe(200);
    expect(resposta.headers['content-type']).toContain('text/plain');
    expect(resposta.body).toContain('cinebridge_http_requisicoes_total');
    expect(resposta.body).toContain('rota="nao_encontrada"');
    expect(resposta.body).not.toContain('rota="/health"');
    expect(resposta.body).not.toContain('rota="/metrics"');
    expect(resposta.body).toContain('servico="cinebridge-notificacoes"');
    expect(resposta.body).toContain('nodejs_heap_size_used_bytes');
    await app.close();
  });

  it('não existe quando as métricas não são informadas', async () => {
    const app = criarApp(true);

    const resposta = await app.inject({ method: 'GET', url: '/metrics' });

    expect(resposta.statusCode).toBe(404);
    await app.close();
  });
});
