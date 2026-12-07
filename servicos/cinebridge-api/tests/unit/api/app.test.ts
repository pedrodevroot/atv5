import Type from 'typebox';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { construirApp, type App } from '../../../src/app.js';
import { ConsultarSaude } from '../../../src/application/use-cases/consultar-saude.js';
import { criarMetricas } from '../../../src/infrastructure/observabilidade/metricas.js';
import { criarCasosMemoria } from '../../fixtures/api.js';

describe('API HTTP', () => {
  let app: App;

  beforeEach(async () => {
    const consultarSaude = new ConsultarSaude([
      { nome: 'postgres', verificar: () => Promise.resolve(false) },
    ]);
    app = await construirApp({ consultarSaude, casos: criarCasosMemoria().casos });

    app.get('/teste/indisponivel', async () => {
      throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5434'), {
        code: 'ECONNREFUSED',
      });
    });
    app.get('/teste/host-inexistente', async () => {
      throw Object.assign(new Error('getaddrinfo ENOTFOUND postgres'), { code: 'ENOTFOUND' });
    });
    app.post(
      '/teste/validacao',
      { schema: { body: Type.Object({ nome: Type.String({ minLength: 3 }) }) } },
      async () => ({ ok: true }),
    );
    app.post(
      '/teste/estrito',
      {
        schema: {
          body: Type.Object({ valor: Type.Number() }, { additionalProperties: false }),
        },
      },
      async () => ({ ok: true }),
    );
    app.get('/teste/falha', async () => {
      throw new Error('segredo interno');
    });
    app.get('/teste/conflito', async () => {
      throw Object.assign(new Error('Recurso em conflito'), { statusCode: 409, code: 'CONFLITO' });
    });
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /health responde 503 com o estado degradado quando uma dependência cai', async () => {
    const resposta = await app.inject({ method: 'GET', url: '/health' });

    expect(resposta.statusCode).toBe(503);
    expect(resposta.json()).toMatchObject({
      status: 'degradado',
      dependencias: { postgres: 'indisponivel' },
    });
  });

  it('GET /health responde 200 quando banco e RabbitMQ estão disponíveis', async () => {
    const disponiveis = await construirApp({
      consultarSaude: new ConsultarSaude([
        { nome: 'postgres', verificar: () => Promise.resolve(true) },
        { nome: 'rabbitmq', verificar: () => Promise.resolve(true) },
      ]),
      casos: criarCasosMemoria().casos,
    });

    const resposta = await disponiveis.inject({ method: 'GET', url: '/health' });
    await disponiveis.close();

    expect(resposta.statusCode).toBe(200);
    expect(resposta.json()).toMatchObject({
      status: 'ok',
      dependencias: { postgres: 'disponivel', rabbitmq: 'disponivel' },
    });
  });

  it('GET /health responde 503 quando só o RabbitMQ está fora', async () => {
    const semFila = await construirApp({
      consultarSaude: new ConsultarSaude([
        { nome: 'postgres', verificar: () => Promise.resolve(true) },
        { nome: 'rabbitmq', verificar: () => Promise.resolve(false) },
      ]),
      casos: criarCasosMemoria().casos,
    });

    const resposta = await semFila.inject({ method: 'GET', url: '/health' });
    await semFila.close();

    expect(resposta.statusCode).toBe(503);
    expect(resposta.json()).toMatchObject({
      status: 'degradado',
      dependencias: { postgres: 'disponivel', rabbitmq: 'indisponivel' },
    });
  });

  it('propaga o x-request-id recebido', async () => {
    const resposta = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': 'req-123' },
    });

    expect(resposta.headers['x-request-id']).toBe('req-123');
  });

  it('gera um x-request-id quando o cliente não envia', async () => {
    const resposta = await app.inject({ method: 'GET', url: '/health' });

    expect(resposta.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('troca por um id gerado o x-request-id longo demais ou com caracteres inválidos', async () => {
    const longo = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': 'r'.repeat(65) },
    });
    const invalido = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': 'id com espaço\n' },
    });
    const limite = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': 'r'.repeat(64) },
    });

    expect(longo.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(invalido.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(limite.headers['x-request-id']).toBe('r'.repeat(64));
  });

  it('publica a documentação OpenAPI com a rota de saúde', async () => {
    const resposta = await app.inject({ method: 'GET', url: '/docs/json' });
    const documento = resposta.json<{
      paths: Record<string, { get?: { responses?: Record<string, unknown> } }>;
    }>();

    expect(resposta.statusCode).toBe(200);
    expect(Object.keys(documento.paths)).toContain('/health');
    expect(Object.keys(documento.paths['/health']?.get?.responses ?? {})).toEqual(['200', '503']);
  });

  it('padroniza erros de validação com status 400', async () => {
    const resposta = await app.inject({
      method: 'POST',
      url: '/teste/validacao',
      payload: { nome: 'ab' },
    });

    expect(resposta.statusCode).toBe(400);
    expect(resposta.json()).toMatchObject({
      codigo: 'REQUISICAO_INVALIDA',
      detalhes: [expect.stringContaining('/nome')],
    });
  });

  it('recusa campos fora do contrato em vez de descartá-los em silêncio', async () => {
    const resposta = await app.inject({
      method: 'POST',
      url: '/teste/estrito',
      payload: { valor: 1, estrategiaa: 'cosseno' },
    });

    expect(resposta.statusCode).toBe(400);
    expect(resposta.json()).toMatchObject({ codigo: 'REQUISICAO_INVALIDA' });
  });

  it('não converte texto em número no corpo', async () => {
    const resposta = await app.inject({
      method: 'POST',
      url: '/teste/estrito',
      payload: { valor: '280000' },
    });

    expect(resposta.statusCode).toBe(400);
  });

  it('oculta detalhes de erros inesperados', async () => {
    const resposta = await app.inject({ method: 'GET', url: '/teste/falha' });

    expect(resposta.statusCode).toBe(500);
    expect(resposta.json()).toEqual({
      codigo: 'ERRO_INTERNO',
      mensagem: 'Erro interno do servidor.',
    });
  });

  it('responde 503 com retry-after quando uma dependência está fora do ar', async () => {
    const resposta = await app.inject({ method: 'GET', url: '/teste/indisponivel' });

    expect(resposta.statusCode).toBe(503);
    expect(resposta.headers['retry-after']).toBe('5');
    expect(resposta.json()).toMatchObject({ codigo: 'SERVICO_INDISPONIVEL' });
  });

  it('responde 503 quando o host do banco não é encontrado (container parado)', async () => {
    const resposta = await app.inject({ method: 'GET', url: '/teste/host-inexistente' });

    expect(resposta.statusCode).toBe(503);
    expect(resposta.json()).toMatchObject({ codigo: 'SERVICO_INDISPONIVEL' });
  });

  it('preserva status e código de erros de cliente', async () => {
    const resposta = await app.inject({ method: 'GET', url: '/teste/conflito' });

    expect(resposta.statusCode).toBe(409);
    expect(resposta.json()).toEqual({ codigo: 'CONFLITO', mensagem: 'Recurso em conflito' });
  });
});

describe('API HTTP: observabilidade', () => {
  const dependencias = () => ({
    consultarSaude: new ConsultarSaude([]),
    casos: criarCasosMemoria().casos,
  });

  it('expõe /metrics, conta as rotas de negócio e não conta /health nem /metrics', async () => {
    const metricas = criarMetricas({ servico: 'cinebridge-api' });
    const app = await construirApp(dependencias(), { metricas });

    await app.inject({ method: 'GET', url: '/health' });
    await app.inject({ method: 'GET', url: '/rota-que-nao-existe' });
    const resposta = await app.inject({ method: 'GET', url: '/metrics' });
    await app.close();

    expect(resposta.statusCode).toBe(200);
    expect(resposta.headers['content-type']).toContain('text/plain');
    expect(resposta.body).toContain('cinebridge_http_requisicoes_total');
    expect(resposta.body).toContain('servico="cinebridge-api"');
    expect(resposta.body).toContain('rota="nao_encontrada"');
    expect(resposta.body).not.toContain('rota="/health"');
    expect(resposta.body).not.toContain('rota="/metrics"');
  });

  it('usa o texto agregado quando a obtenção das métricas é injetada', async () => {
    const app = await construirApp(dependencias(), {
      metricas: criarMetricas({ servico: 'cinebridge-api' }),
      obterTextoMetricas: () => Promise.resolve('# agregado\n'),
    });

    const resposta = await app.inject({ method: 'GET', url: '/metrics' });
    await app.close();

    expect(resposta.body).toBe('# agregado\n');
  });
});
