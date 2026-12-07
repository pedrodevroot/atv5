import { randomUUID } from 'node:crypto';
import { AggregatorRegistry, type Registry } from 'prom-client';

export const TIPO_PEDIDO_METRICAS = 'cinebridge:metricas:pedido';
export const TIPO_RESPOSTA_METRICAS = 'cinebridge:metricas:resposta';
export const TIPO_COLETA_METRICAS = 'cinebridge:metricas:coleta';
export const TIPO_PARCIAL_METRICAS = 'cinebridge:metricas:parcial';
export const PRAZO_AGREGACAO_MS = 5_000;

type MetricasJson = Awaited<ReturnType<Registry['getMetricsAsJSON']>>;

interface MensagemIpc {
  readonly tipo: string;
  readonly id: string;
  readonly texto?: string;
  readonly metricas?: MetricasJson;
}

export interface ProcessoTrabalhador {
  send?: (mensagem: unknown) => boolean;
  on(evento: 'message', ouvinte: (mensagem: unknown) => void): unknown;
  off(evento: 'message', ouvinte: (mensagem: unknown) => void): unknown;
}

export interface TrabalhadorCluster {
  isConnected(): boolean;
  send(mensagem: unknown): boolean;
}

export interface ClusterPrimario {
  readonly workers?: Record<string, TrabalhadorCluster | undefined>;
  on(
    evento: 'message',
    ouvinte: (trabalhador: TrabalhadorCluster, mensagem: unknown) => void,
  ): unknown;
}

export interface LoggerAgregador {
  warn(dados: object, mensagem: string): void;
}

function comoMensagem(valor: unknown, tipo: string): MensagemIpc | undefined {
  if (typeof valor !== 'object' || valor === null) {
    return undefined;
  }
  const candidata = valor as Partial<MensagemIpc>;
  return candidata.tipo === tipo && typeof candidata.id === 'string'
    ? (candidata as MensagemIpc)
    : undefined;
}

export function ligarColetaDoTrabalhador(processo: ProcessoTrabalhador, registro: Registry): void {
  processo.on('message', (valor) => {
    const pedido = comoMensagem(valor, TIPO_COLETA_METRICAS);
    if (pedido === undefined || processo.send === undefined) {
      return;
    }
    const enviar = (resposta: unknown) => processo.send?.(resposta);
    void registro.getMetricsAsJSON().then((metricas) => {
      enviar({ tipo: TIPO_PARCIAL_METRICAS, id: pedido.id, metricas });
    });
  });
}

export interface OpcoesObterTextoCluster {
  readonly prazoMs?: number;
  readonly gerarId?: () => string;
}

export function criarObterTextoCluster(
  processo: ProcessoTrabalhador,
  registro: Registry,
  opcoes: OpcoesObterTextoCluster = {},
): () => Promise<string> {
  const prazoMs = opcoes.prazoMs ?? PRAZO_AGREGACAO_MS;
  const gerarId = opcoes.gerarId ?? randomUUID;
  return () => {
    if (processo.send === undefined) {
      return registro.metrics();
    }
    const enviar = (mensagem: unknown) => processo.send?.(mensagem);
    const id = gerarId();
    return new Promise<string>((resolver) => {
      const concluir = (texto: string | undefined) => {
        clearTimeout(temporizador);
        processo.off('message', ouvinte);
        if (texto === undefined) {
          resolver(registro.metrics());
          return;
        }
        resolver(texto);
      };
      const ouvinte = (valor: unknown) => {
        const resposta = comoMensagem(valor, TIPO_RESPOSTA_METRICAS);
        if (resposta?.id === id) {
          concluir(resposta.texto);
        }
      };
      const temporizador = setTimeout(() => {
        concluir(undefined);
      }, prazoMs);
      processo.on('message', ouvinte);
      enviar({ tipo: TIPO_PEDIDO_METRICAS, id });
    });
  };
}

export interface OpcoesAgregadorPrimario {
  readonly servico: string;
  readonly prazoMs?: number;
  readonly gerarId?: () => string;
  readonly logger?: LoggerAgregador;
}

interface ColetaPendente {
  esperando: number;
  readonly parciais: MetricasJson[];
  concluir(): void;
}

export function ligarAgregadorPrimario(
  cluster: ClusterPrimario,
  opcoes: OpcoesAgregadorPrimario,
): { coletar: () => Promise<string> } {
  const prazoMs = opcoes.prazoMs ?? PRAZO_AGREGACAO_MS;
  const gerarId = opcoes.gerarId ?? randomUUID;
  const pendentes = new Map<string, ColetaPendente>();

  const agregar = (parciais: readonly MetricasJson[]): Promise<string> => {
    const agregado = AggregatorRegistry.aggregate([...parciais]);
    agregado.setDefaultLabels({ servico: opcoes.servico });
    return agregado.metrics();
  };

  const coletar = (): Promise<string> => {
    const conectados = Object.values(cluster.workers ?? {}).filter(
      (trabalhador): trabalhador is TrabalhadorCluster => trabalhador?.isConnected() === true,
    );
    if (conectados.length === 0) {
      return Promise.resolve('');
    }
    const id = gerarId();
    return new Promise<string>((resolver) => {
      const coleta: ColetaPendente = {
        esperando: conectados.length,
        parciais: [],
        concluir: () => {
          clearTimeout(temporizador);
          pendentes.delete(id);
          if (coleta.esperando > 0) {
            opcoes.logger?.warn(
              { id, faltando: coleta.esperando },
              'Agregação de métricas concluída sem resposta de todos os trabalhadores',
            );
          }
          resolver(agregar(coleta.parciais));
        },
      };
      const temporizador = setTimeout(() => {
        coleta.concluir();
      }, prazoMs);
      pendentes.set(id, coleta);
      for (const trabalhador of conectados) {
        trabalhador.send({ tipo: TIPO_COLETA_METRICAS, id });
      }
    });
  };

  cluster.on('message', (trabalhador, valor) => {
    const parcial = comoMensagem(valor, TIPO_PARCIAL_METRICAS);
    if (parcial?.metricas !== undefined) {
      const coleta = pendentes.get(parcial.id);
      if (coleta !== undefined) {
        coleta.parciais.push(parcial.metricas);
        coleta.esperando -= 1;
        if (coleta.esperando === 0) {
          coleta.concluir();
        }
      }
      return;
    }
    const pedido = comoMensagem(valor, TIPO_PEDIDO_METRICAS);
    if (pedido !== undefined) {
      void coletar().then((texto) => {
        trabalhador.send({ tipo: TIPO_RESPOSTA_METRICAS, id: pedido.id, texto });
      });
    }
  });

  return { coletar };
}
