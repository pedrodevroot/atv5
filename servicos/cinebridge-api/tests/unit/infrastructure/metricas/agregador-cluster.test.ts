import { EventEmitter } from 'node:events';
import { Gauge, Registry } from 'prom-client';
import { describe, expect, it, vi } from 'vitest';
import {
  TIPO_COLETA_METRICAS,
  TIPO_PARCIAL_METRICAS,
  TIPO_PEDIDO_METRICAS,
  TIPO_RESPOSTA_METRICAS,
  criarObterTextoCluster,
  ligarAgregadorPrimario,
  ligarColetaDoTrabalhador,
  type ClusterPrimario,
  type ProcessoTrabalhador,
  type TrabalhadorCluster,
} from '../../../../src/infrastructure/metricas/agregador-cluster.js';

function registroDoTrabalhador(
  valores: { sum: number; min: number; max: number },
  servico = 'cinebridge-api',
) {
  const registro = new Registry();
  registro.setDefaultLabels({ servico });
  new Gauge({ name: 'g_soma', help: 'h', aggregator: 'sum', registers: [registro] }).set(
    valores.sum,
  );
  new Gauge({ name: 'g_min', help: 'h', aggregator: 'min', registers: [registro] }).set(
    valores.min,
  );
  new Gauge({ name: 'g_max', help: 'h', aggregator: 'max', registers: [registro] }).set(
    valores.max,
  );
  return registro;
}

class ProcessoFalso extends EventEmitter implements ProcessoTrabalhador {
  readonly enviadas: unknown[] = [];
  send: ((mensagem: unknown) => boolean) | undefined = (mensagem) => {
    this.enviadas.push(mensagem);
    return true;
  };
}

class TrabalhadorFalso implements TrabalhadorCluster {
  readonly enviadas: unknown[] = [];
  constructor(
    private readonly aoReceber: (mensagem: unknown) => void = () => undefined,
    private readonly conectado = true,
  ) {}
  isConnected(): boolean {
    return this.conectado;
  }
  send(mensagem: unknown): boolean {
    this.enviadas.push(mensagem);
    this.aoReceber(mensagem);
    return true;
  }
}

class ClienteFalso extends EventEmitter implements ClusterPrimario {
  workers: Record<string, TrabalhadorCluster | undefined> = {};
}

function linhas(texto: string, nome: string): string[] {
  return texto.split('\n').filter((linha) => linha.startsWith(nome));
}

describe('agregação de métricas do cluster', () => {
  it('agrega com sum, min e max preservando o rótulo servico', async () => {
    const cluster = new ClienteFalso();
    const registros = [
      registroDoTrabalhador({ sum: 2, min: 5, max: 5 }),
      registroDoTrabalhador({ sum: 3, min: 1, max: 9 }),
    ];
    const trabalhadores = registros.map((registro) => {
      const trabalhador: TrabalhadorFalso = new TrabalhadorFalso((mensagem) => {
        const pedido = mensagem as { id: string };
        void registro.getMetricsAsJSON().then((metricas) => {
          cluster.emit('message', trabalhador, {
            tipo: TIPO_PARCIAL_METRICAS,
            id: pedido.id,
            metricas,
          });
        });
      });
      return trabalhador;
    });
    cluster.workers = { 1: trabalhadores[0], 2: trabalhadores[1] };

    const { coletar } = ligarAgregadorPrimario(cluster, {
      servico: 'cinebridge-api',
      gerarId: () => 'coleta-1',
    });
    const texto = await coletar();

    expect(linhas(texto, 'g_soma{')).toEqual(['g_soma{servico="cinebridge-api"} 5']);
    expect(linhas(texto, 'g_min{')).toEqual(['g_min{servico="cinebridge-api"} 1']);
    expect(linhas(texto, 'g_max{')).toEqual(['g_max{servico="cinebridge-api"} 9']);
    expect(trabalhadores[0]?.enviadas[0]).toEqual({ tipo: TIPO_COLETA_METRICAS, id: 'coleta-1' });
  });

  it('sem trabalhadores conectados devolve texto vazio', async () => {
    const cluster = new ClienteFalso();
    cluster.workers = { 1: new TrabalhadorFalso(undefined, false), 2: undefined };

    const { coletar } = ligarAgregadorPrimario(cluster, { servico: 'cinebridge-api' });

    expect(await coletar()).toBe('');
  });

  it('conclui no prazo avisando quando falta resposta de algum trabalhador', async () => {
    vi.useFakeTimers();
    try {
      const cluster = new ClienteFalso();
      const registro = registroDoTrabalhador({ sum: 4, min: 4, max: 4 });
      const respondedor: TrabalhadorFalso = new TrabalhadorFalso((mensagem) => {
        const pedido = mensagem as { id: string };
        void registro.getMetricsAsJSON().then((metricas) => {
          cluster.emit('message', respondedor, {
            tipo: TIPO_PARCIAL_METRICAS,
            id: pedido.id,
            metricas,
          });
        });
      });
      cluster.workers = { 1: respondedor, 2: new TrabalhadorFalso() };
      const logger = { warn: vi.fn() };
      const { coletar } = ligarAgregadorPrimario(cluster, {
        servico: 'cinebridge-api',
        prazoMs: 100,
        gerarId: () => 'x',
        logger,
      });

      const pendente = coletar();
      await vi.advanceTimersByTimeAsync(100);
      const texto = await pendente;

      expect(linhas(texto, 'g_soma{')).toEqual(['g_soma{servico="cinebridge-api"} 4']);
      expect(logger.warn).toHaveBeenCalledWith(
        { id: 'x', faltando: 1 },
        expect.stringContaining('sem resposta'),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignora mensagens fora do protocolo e parciais de coletas desconhecidas', () => {
    const cluster = new ClienteFalso();
    ligarAgregadorPrimario(cluster, { servico: 'cinebridge-api' });
    const trabalhador = new TrabalhadorFalso();

    cluster.emit('message', trabalhador, 'texto');
    cluster.emit('message', trabalhador, null);
    cluster.emit('message', trabalhador, { tipo: 'outro', id: 'a' });
    cluster.emit('message', trabalhador, { tipo: TIPO_PARCIAL_METRICAS, id: 'z', metricas: [] });

    expect(trabalhador.enviadas).toEqual([]);
  });

  it('atende o pedido de um trabalhador respondendo com o texto agregado', async () => {
    const cluster = new ClienteFalso();
    const registro = registroDoTrabalhador({ sum: 7, min: 7, max: 7 });
    const solicitante: TrabalhadorFalso = new TrabalhadorFalso((mensagem) => {
      const dados = mensagem as { tipo: string; id: string };
      if (dados.tipo === TIPO_COLETA_METRICAS) {
        void registro.getMetricsAsJSON().then((metricas) => {
          cluster.emit('message', solicitante, {
            tipo: TIPO_PARCIAL_METRICAS,
            id: dados.id,
            metricas,
          });
        });
      }
    });
    cluster.workers = { 1: solicitante };
    ligarAgregadorPrimario(cluster, { servico: 'cinebridge-api', gerarId: () => 'ag' });

    cluster.emit('message', solicitante, { tipo: TIPO_PEDIDO_METRICAS, id: 'pedido-1' });
    await vi.waitFor(() => {
      expect(solicitante.enviadas).toHaveLength(2);
    });

    const resposta = solicitante.enviadas[1] as { tipo: string; id: string; texto: string };
    expect(resposta.tipo).toBe(TIPO_RESPOSTA_METRICAS);
    expect(resposta.id).toBe('pedido-1');
    expect(linhas(resposta.texto, 'g_soma{')).toEqual(['g_soma{servico="cinebridge-api"} 7']);
  });
});

describe('lado do trabalhador', () => {
  it('responde ao pedido de coleta com as métricas do próprio registro', async () => {
    const processo = new ProcessoFalso();
    const registro = registroDoTrabalhador({ sum: 1, min: 1, max: 1 });
    ligarColetaDoTrabalhador(processo, registro);

    processo.emit('message', { tipo: 'outro', id: '1' });
    processo.emit('message', { tipo: TIPO_COLETA_METRICAS, id: 'c1' });
    await vi.waitFor(() => {
      expect(processo.enviadas).toHaveLength(1);
    });

    expect(processo.enviadas[0]).toMatchObject({ tipo: TIPO_PARCIAL_METRICAS, id: 'c1' });
  });

  it('sem canal IPC ignora o pedido de coleta', () => {
    const processo = new ProcessoFalso();
    processo.send = undefined;
    ligarColetaDoTrabalhador(processo, new Registry());

    expect(() => processo.emit('message', { tipo: TIPO_COLETA_METRICAS, id: 'c' })).not.toThrow();
  });

  it('obtém o texto agregado pelo primário', async () => {
    const processo = new ProcessoFalso();
    const obter = criarObterTextoCluster(processo, new Registry(), { gerarId: () => 'id-9' });

    const pendente = obter();
    expect(processo.enviadas).toEqual([{ tipo: TIPO_PEDIDO_METRICAS, id: 'id-9' }]);
    processo.emit('message', { tipo: TIPO_RESPOSTA_METRICAS, id: 'outro', texto: 'errado' });
    processo.emit('message', { tipo: TIPO_RESPOSTA_METRICAS, id: 'id-9', texto: 'agregado' });

    expect(await pendente).toBe('agregado');
    expect(processo.listenerCount('message')).toBe(0);
  });

  it('cai no registro local quando o primário não responde a tempo', async () => {
    vi.useFakeTimers();
    try {
      const processo = new ProcessoFalso();
      const registro = registroDoTrabalhador({ sum: 2, min: 2, max: 2 });
      const obter = criarObterTextoCluster(processo, registro, { prazoMs: 50 });

      const pendente = obter();
      await vi.advanceTimersByTimeAsync(50);

      expect(await pendente).toContain('g_soma{servico="cinebridge-api"} 2');
    } finally {
      vi.useRealTimers();
    }
  });

  it('cai no registro local quando a resposta vem sem texto', async () => {
    const processo = new ProcessoFalso();
    const registro = registroDoTrabalhador({ sum: 6, min: 6, max: 6 });
    const obter = criarObterTextoCluster(processo, registro, { gerarId: () => 'k' });

    const pendente = obter();
    processo.emit('message', { tipo: TIPO_RESPOSTA_METRICAS, id: 'k' });

    expect(await pendente).toContain('g_soma{servico="cinebridge-api"} 6');
  });

  it('sem IPC (processo único) usa o registro local direto', async () => {
    const processo = new ProcessoFalso();
    processo.send = undefined;
    const registro = registroDoTrabalhador({ sum: 8, min: 8, max: 8 });

    expect(await criarObterTextoCluster(processo, registro)()).toContain(
      'g_soma{servico="cinebridge-api"} 8',
    );
  });
});
