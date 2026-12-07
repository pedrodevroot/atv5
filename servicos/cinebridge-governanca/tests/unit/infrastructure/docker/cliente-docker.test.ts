import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ClienteDocker,
  ErroDocker,
  VerificadorDocker,
  nomeContainer,
  requisitarPorSocket,
  type PedidoDocker,
  type RespostaDocker,
} from '../../../../src/infrastructure/docker/cliente-docker.js';

type Rota = (pedido: PedidoDocker) => RespostaDocker | Promise<RespostaDocker>;

function json(corpo: unknown, status = 200): RespostaDocker {
  return { status, corpo: JSON.stringify(corpo) };
}

function montar(rotas: Record<string, Rota>) {
  const pedidos: PedidoDocker[] = [];
  const cliente = new ClienteDocker({
    socket: '/var/run/docker.sock',
    tempoLimiteMs: 1_000,
    requisitar: async (pedido) => {
      pedidos.push(pedido);
      const chave = `${pedido.metodo} ${pedido.caminho.split('?')[0] ?? ''}`;
      const rota = rotas[chave];
      if (rota === undefined) {
        return json({ message: `sem rota ${chave}` }, 404);
      }
      return rota(pedido);
    },
  });
  return { cliente, pedidos };
}

const VERSAO: Record<string, Rota> = { 'GET /version': () => json({ ApiVersion: '1.54' }) };

describe('ClienteDocker: negociação de versão', () => {
  it('consulta /version uma vez e prefixa as chamadas seguintes', async () => {
    const { cliente, pedidos } = montar({
      ...VERSAO,
      'GET /v1.54/_ping': () => ({ status: 200, corpo: 'OK' }),
    });
    await expect(cliente.ping()).resolves.toBe(true);
    await expect(cliente.ping()).resolves.toBe(true);
    expect(pedidos.map((pedido) => pedido.caminho)).toEqual([
      '/version',
      '/v1.54/_ping',
      '/v1.54/_ping',
    ]);
  });

  it('tenta de novo depois de falhar na negociação', async () => {
    let tentativas = 0;
    const { cliente } = montar({
      'GET /version': () => {
        tentativas += 1;
        return tentativas === 1 ? json({ message: 'erro' }, 500) : json({ ApiVersion: '1.50' });
      },
    });
    await expect(cliente.versaoApi()).rejects.toThrow('(500): erro');
    await expect(cliente.versaoApi()).resolves.toBe('/v1.50');
  });

  it('recusa resposta sem ApiVersion', async () => {
    const { cliente } = montar({ 'GET /version': () => json({}) });
    await expect(cliente.versaoApi()).rejects.toThrow('não informou a versão');
  });

  it('transforma falha de transporte em ErroDocker com status 0', async () => {
    const cliente = new ClienteDocker({
      socket: '/nao/existe.sock',
      requisitar: () => Promise.reject(new Error('ENOENT')),
    });
    const erro = await cliente.ping().catch((falha: unknown) => falha);
    expect(erro).toBeInstanceOf(ErroDocker);
    expect(erro).toMatchObject({ status: 0 });
    expect((erro as Error).message).toContain('/nao/existe.sock: ENOENT');
    const textual = new ClienteDocker({
      socket: 's',
      requisitar: async () => {
        const motivo: unknown = 'texto';
        throw motivo;
      },
    });
    await expect(textual.ping()).rejects.toThrow('texto');
  });
});

describe('ClienteDocker: consultas', () => {
  it('lista os containers da rede com filtro e nomes sem barra', async () => {
    const { cliente, pedidos } = montar({
      ...VERSAO,
      'GET /v1.54/containers/json': () =>
        json([
          { Id: 'a', Names: ['/cinebridge-api'], Labels: { x: 'y' } },
          { Id: 'b', Labels: null },
        ]),
    });
    await expect(cliente.listarContainers('cinebridge-net')).resolves.toEqual([
      { id: 'a', nome: 'cinebridge-api', rotulos: { x: 'y' } },
      { id: 'b', nome: 'b', rotulos: {} },
    ]);
    expect(decodeURIComponent(pedidos[1]?.caminho ?? '')).toBe(
      '/v1.54/containers/json?filters={"network":["cinebridge-net"]}',
    );
  });

  it('lista réplicas pelo rótulo, inclusive paradas', async () => {
    const { cliente, pedidos } = montar({
      ...VERSAO,
      'GET /v1.54/containers/json': () => json([]),
    });
    await cliente.listarReplicas();
    expect(decodeURIComponent(pedidos[1]?.caminho ?? '')).toBe(
      '/v1.54/containers/json?all=true&filters={"label":["cinebridge.governanca.replica=true"]}',
    );
  });

  it('lê as estatísticas one-shot (cgroup v2 e v1)', async () => {
    const respostas = [
      {
        cpu_stats: {
          cpu_usage: { total_usage: 10 },
          system_cpu_usage: 100,
          online_cpus: 4,
        },
        memory_stats: { usage: 1_000, stats: { inactive_file: 100 } },
      },
      {
        cpu_stats: { cpu_usage: { total_usage: 5, percpu_usage: [1, 2] }, system_cpu_usage: 50 },
        memory_stats: { usage: 900, stats: { total_inactive_file: 90 } },
      },
      {},
    ];
    const { cliente, pedidos } = montar({
      ...VERSAO,
      'GET /v1.54/containers/abc/stats': () => json(respostas.shift()),
    });
    await expect(cliente.estatisticas('abc')).resolves.toEqual({
      cpuTotal: 10,
      cpuSistema: 100,
      cpusOnline: 4,
      memoriaUso: 1_000,
      memoriaInativa: 100,
    });
    await expect(cliente.estatisticas('abc')).resolves.toMatchObject({
      cpusOnline: 2,
      memoriaInativa: 90,
    });
    await expect(cliente.estatisticas('abc')).resolves.toEqual({
      cpuTotal: undefined,
      cpuSistema: undefined,
      cpusOnline: undefined,
      memoriaUso: undefined,
      memoriaInativa: undefined,
    });
    expect(pedidos[1]?.caminho).toBe('/v1.54/containers/abc/stats?stream=false&one-shot=true');
  });

  it('lê o tamanho dos volumes ignorando os não calculados', async () => {
    const { cliente } = montar({
      ...VERSAO,
      'GET /v1.54/system/df': () =>
        json({
          Volumes: [
            { Name: 'cinebridge-loki-dados', UsageData: { Size: 10 } },
            { Name: 'x', UsageData: { Size: -1 } },
            { Name: 'y', UsageData: null },
          ],
        }),
    });
    await expect(cliente.volumes()).resolves.toEqual([
      { nome: 'cinebridge-loki-dados', tamanhoBytes: 10 },
    ]);
    const vazio = montar({ ...VERSAO, 'GET /v1.54/system/df': () => json({}) });
    await expect(vazio.cliente.volumes()).resolves.toEqual([]);
  });

  it('informa 404 de container inexistente', async () => {
    const { cliente } = montar(VERSAO);
    const erro = await cliente.inspecionar('nada').catch((falha: unknown) => falha);
    expect(erro).toMatchObject({ status: 404 });
  });
});

describe('ClienteDocker: ciclo de vida', () => {
  it('cria, inicia, para e remove', async () => {
    const { cliente, pedidos } = montar({
      ...VERSAO,
      'POST /v1.54/containers/create': () => json({ Id: 'novo' }, 201),
      'POST /v1.54/containers/novo/start': () => ({ status: 204, corpo: '' }),
      'POST /v1.54/containers/novo/stop': () => ({ status: 304, corpo: '' }),
      'DELETE /v1.54/containers/novo': () => ({ status: 204, corpo: '' }),
    });
    await expect(cliente.criar('r-1', { Image: 'x' })).resolves.toBe('novo');
    await cliente.iniciar('novo');
    await cliente.parar('novo');
    await cliente.remover('novo');
    expect(pedidos.slice(1).map((pedido) => `${pedido.metodo} ${pedido.caminho}`)).toEqual([
      'POST /v1.54/containers/create?name=r-1',
      'POST /v1.54/containers/novo/start',
      'POST /v1.54/containers/novo/stop?t=10',
      'DELETE /v1.54/containers/novo?force=true',
    ]);
    expect(pedidos[1]?.corpo).toEqual({ Image: 'x' });
    expect(pedidos[3]?.tempoLimiteMs).toBe(11_000);
  });

  it.each([
    [409, '{"message":"Conflict. The container name is already in use"}', 'already in use'],
    [500, 'texto puro', 'texto puro'],
    [500, '', '(500)'],
  ])('falha com %i na criação', async (status, corpo, trecho) => {
    const { cliente } = montar({
      ...VERSAO,
      'POST /v1.54/containers/create': () => ({ status, corpo }),
    });
    const erro = await cliente.criar('r-1', {}).catch((falha: unknown) => falha);
    expect(erro).toBeInstanceOf(ErroDocker);
    expect(erro).toMatchObject({ status });
    expect((erro as Error).message).toContain(trecho);
  });

  it('o verificador usa o _ping', async () => {
    const { cliente } = montar({
      ...VERSAO,
      'GET /v1.54/_ping': () => ({ status: 500, corpo: '' }),
    });
    const verificador = new VerificadorDocker(cliente);
    expect(verificador.nome).toBe('docker');
    await expect(verificador.verificar()).resolves.toBe(false);
  });

  it('nomeia pelo id quando não há nome', () => {
    expect(nomeContainer({ Id: 'abc' })).toBe('abc');
    expect(nomeContainer({ Id: 'abc', Names: ['/x'] })).toBe('x');
  });

  it('usa o socket por padrão', () => {
    expect(new ClienteDocker({ socket: '/var/run/docker.sock' })).toBeInstanceOf(ClienteDocker);
  });
});

describe('requisitarPorSocket', () => {
  let servidor: Server | undefined;

  afterEach(async () => {
    await new Promise<void>((resolver) => {
      if (servidor === undefined) {
        resolver();
        return;
      }
      servidor.close(() => {
        resolver();
      });
      servidor.closeAllConnections();
    });
    servidor = undefined;
  });

  async function servir(tratar: Parameters<typeof createServer>[1]): Promise<string> {
    const caminho =
      process.platform === 'win32'
        ? `\\\\.\\pipe\\cinebridge-governanca-${randomUUID()}`
        : join(tmpdir(), `cinebridge-governanca-${randomUUID()}.sock`);
    servidor = createServer(tratar);
    await new Promise<void>((resolver) => servidor?.listen(caminho, resolver));
    return caminho;
  }

  it('fala HTTP pelo socket com corpo JSON e cabeçalhos', async () => {
    const caminho = await servir((requisicao, resposta) => {
      let corpo = '';
      requisicao.on('data', (parte: Buffer) => (corpo += parte.toString()));
      requisicao.on('end', () => {
        resposta.writeHead(201, { 'content-type': 'application/json' });
        resposta.end(
          JSON.stringify({
            metodo: requisicao.method,
            url: requisicao.url,
            tipo: requisicao.headers['content-type'],
            traceparent: requisicao.headers.traceparent,
            corpo,
          }),
        );
      });
    });
    const resposta = await requisitarPorSocket(caminho)({
      metodo: 'POST',
      caminho: '/v1.54/containers/create',
      corpo: { Image: 'x' },
      cabecalhos: { traceparent: 'tp' },
      tempoLimiteMs: 5_000,
    });
    expect(resposta.status).toBe(201);
    expect(JSON.parse(resposta.corpo)).toEqual({
      metodo: 'POST',
      url: '/v1.54/containers/create',
      tipo: 'application/json',
      traceparent: 'tp',
      corpo: '{"Image":"x"}',
    });

    const semCorpo = await requisitarPorSocket(caminho)({
      metodo: 'GET',
      caminho: '/_ping',
      cabecalhos: {},
      tempoLimiteMs: 5_000,
    });
    expect(JSON.parse(semCorpo.corpo)).toMatchObject({ metodo: 'GET', corpo: '' });
  });

  it('desiste depois do tempo limite', async () => {
    const caminho = await servir(() => undefined);
    await expect(
      requisitarPorSocket(caminho)({
        metodo: 'GET',
        caminho: '/_ping',
        cabecalhos: {},
        tempoLimiteMs: 50,
      }),
    ).rejects.toThrow('tempo esgotado (50 ms)');
  });
});
