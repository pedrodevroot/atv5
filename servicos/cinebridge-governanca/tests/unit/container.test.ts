import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { carregarConfig } from '../../src/config.js';
import { criarContainer } from '../../src/container.js';
import type {
  PedidoDocker,
  RespostaDocker,
} from '../../src/infrastructure/docker/cliente-docker.js';
import {
  NOME_SERVICO,
  criarLogger,
  criarOpcoesLogger,
} from '../../src/infrastructure/logging/logger.js';
import { bytesAlocados } from '../../src/infrastructure/volumes/fonte-volumes-montados.js';

let pasta: string;

beforeEach(async () => {
  pasta = await mkdtemp(join(tmpdir(), 'cinebridge-governanca-container-'));
});

afterEach(async () => {
  await rm(pasta, { recursive: true, force: true });
});

function config(extra: Record<string, string> = {}) {
  return carregarConfig({
    NODE_ENV: 'test',
    GOVERNANCA_DIRETORIO_DADOS: pasta,
    RABBITMQ_PORT: '1',
    ...extra,
  });
}

function dockerFalso(pedidos: PedidoDocker[]) {
  return async (pedido: PedidoDocker): Promise<RespostaDocker> => {
    pedidos.push(pedido);
    if (pedido.caminho === '/version') {
      return { status: 200, corpo: JSON.stringify({ ApiVersion: '1.54' }) };
    }
    if (pedido.caminho.endsWith('/_ping')) {
      return { status: 200, corpo: 'OK' };
    }
    if (pedido.caminho.includes('/system/df')) {
      return { status: 200, corpo: JSON.stringify({ Volumes: [] }) };
    }
    return { status: 200, corpo: '[]' };
  };
}

describe('criarOpcoesLogger', () => {
  it('silencia o log no ambiente de teste', () => {
    expect(criarOpcoesLogger(config()).level).toBe('silent');
  });

  it('usa pino-pretty em desenvolvimento', () => {
    expect(criarOpcoesLogger(config({ NODE_ENV: 'development' })).transport).toMatchObject({
      target: 'pino-pretty',
    });
  });

  it('usa JSON puro em produção com o formato comum e identifica o serviço', () => {
    const opcoes = criarOpcoesLogger(config({ NODE_ENV: 'production', LOG_LEVEL: 'warn' }));
    expect(opcoes.transport).toBeUndefined();
    expect(opcoes.level).toBe('warn');
    expect(opcoes.messageKey).toBe('mensagem');
    expect(opcoes.base).toEqual({ servico: NOME_SERVICO });
    expect(opcoes.redact).toEqual(['req.headers.authorization']);
  });

  it('cria o logger', () => {
    expect(criarLogger(config()).level).toBe('silent');
  });
});

describe('criarContainer', () => {
  it('monta a saúde com RabbitMQ, Prometheus e Docker sem conectar', async () => {
    const pedidos: PedidoDocker[] = [];
    const container = criarContainer(config(), criarLogger(config()), {
      fetch: async () => new Response('ok'),
      requisitarDocker: dockerFalso(pedidos),
    });
    expect(container.verificadores.map((verificador) => verificador.nome)).toEqual([
      'rabbitmq',
      'prometheus',
      'docker',
    ]);
    await expect(container.consultarSaude.executar()).resolves.toMatchObject({
      status: 'degradado',
      dependencias: { rabbitmq: 'indisponivel', prometheus: 'disponivel', docker: 'disponivel' },
    });
    expect(container.lacos.map((laco) => laco.nome)).toEqual([
      'coleta-containers',
      'coleta-volumes',
      'avaliacao-regras',
    ]);
    await container.encerrar();
  });

  it('inicia carregando o estado, adotando réplicas e ligando os laços; encerra uma vez', async () => {
    const pedidos: PedidoDocker[] = [];
    const razoes: number[] = [];
    const container = criarContainer(
      config({ RABBITMQ_RECONEXAO_MS: '100000' }),
      criarLogger(config()),
      {
        fetch: async () =>
          new Response(
            JSON.stringify({ status: 'success', data: { resultType: 'vector', result: [] } }),
          ),
        requisitarDocker: dockerFalso(pedidos),
        amostrador: { definirRazao: (razao) => razoes.push(razao) },
      },
    );
    await container.iniciar();
    expect(container.lacos.every((laco) => laco.emExecucao)).toBe(true);
    expect(container.motor.estado.revisao).toBe(0);
    await new Promise((resolver) => setTimeout(resolver, 50));
    const encerramento = container.encerrar();
    expect(container.encerrar()).toBe(encerramento);
    await encerramento;
    expect(container.lacos.some((laco) => laco.emExecucao)).toBe(false);
    expect(
      pedidos.some((pedido) =>
        decodeURIComponent(pedido.caminho).includes('cinebridge.governanca.replica'),
      ),
    ).toBe(true);
    const texto = await container.metricas.registro.metrics();
    expect(texto).toContain('cinebridge_governanca_replicas{servico="cinebridge-api"} 0');
    expect(texto).toMatch(
      /cinebridge_governanca_configuracao_revisao\{servico="cinebridge-governanca"\} 0/,
    );
  });

  it('coleta os volumes montados pelos bytes ocupados em disco, não pelo tamanho aparente', async () => {
    const volumes = join(pasta, 'volumes');
    const jaeger = join(volumes, 'cinebridge-jaeger-dados');
    await mkdir(jaeger, { recursive: true });
    await writeFile(join(jaeger, '00001.mem'), Buffer.alloc(8_000, 1));
    const container = criarContainer(
      config({ GOVERNANCA_DIRETORIO_VOLUMES: volumes }),
      criarLogger(config()),
      {
        requisitarDocker: async () => ({
          status: 200,
          corpo: JSON.stringify({
            ApiVersion: '1.54',
            Volumes: [
              { Name: 'cinebridge-jaeger-dados', UsageData: { Size: 2_282_749_998 } },
              { Name: 'cinebridge-pgdata', UsageData: { Size: 1_234 } },
            ],
          }),
        }),
      },
    );
    await container.coletor.coletarVolumes();
    const texto = await container.metricas.registro.metrics();
    expect(texto).toContain(
      `cinebridge_volume_dados_bytes{volume="cinebridge-jaeger-dados",servico="cinebridge-governanca"} ${String(await bytesAlocados(jaeger))}`,
    );
    expect(texto).toContain(
      'cinebridge_volume_dados_bytes{volume="cinebridge-pgdata",servico="cinebridge-governanca"} 1234',
    );
    await container.encerrar();
  });

  it('encerra mesmo se não conseguir remover as réplicas', async () => {
    const container = criarContainer(config(), criarLogger(config()), {
      requisitarDocker: () => Promise.reject(new Error('sem docker')),
    });
    await expect(container.encerrar()).resolves.toBeUndefined();
  });

  it('usa os clientes reais por padrão', async () => {
    const container = criarContainer(config(), criarLogger(config()));
    expect(container.clientePrometheus).toBeDefined();
    await container.conexaoRabbitMQ.encerrar();
  });
});
