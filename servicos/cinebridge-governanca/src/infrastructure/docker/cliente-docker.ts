import { request } from 'node:http';
import type {
  ContainerRede,
  EstatisticasContainer,
  FonteRecursos,
  VolumeDados,
} from '../../application/ports/fonte-recursos.js';
import { cabecalhosRastreados } from '../prometheus/cliente-prometheus.js';

export interface PedidoDocker {
  readonly metodo: 'GET' | 'POST' | 'DELETE';
  readonly caminho: string;
  readonly corpo?: unknown;
  readonly cabecalhos: Readonly<Record<string, string>>;
  readonly tempoLimiteMs: number;
}

export interface RespostaDocker {
  readonly status: number;
  readonly corpo: string;
}

export type RequisitarDocker = (pedido: PedidoDocker) => Promise<RespostaDocker>;

export interface OpcoesClienteDocker {
  readonly socket: string;
  readonly tempoLimiteMs?: number;
  readonly requisitar?: RequisitarDocker;
}

export const TEMPO_LIMITE_DOCKER_MS = 30_000;
export const ROTULO_REPLICA = 'cinebridge.governanca.replica';
export const TEMPO_PARADA_S = 10;

export class ErroDocker extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
    opcoes?: { cause?: unknown },
  ) {
    super(mensagem, opcoes);
    this.name = 'ErroDocker';
  }
}

export interface ResumoContainer {
  readonly Id: string;
  readonly Names?: readonly string[];
  readonly Labels?: Readonly<Record<string, string>> | null;
  readonly State?: string;
}

export interface InspecaoContainer {
  readonly Id: string;
  readonly Name?: string;
  readonly Config?: {
    readonly Image?: string;
    readonly Env?: readonly string[] | null;
    readonly Healthcheck?: unknown;
    readonly ExposedPorts?: Readonly<Record<string, unknown>> | null;
  };
  readonly HostConfig?: {
    readonly RestartPolicy?: unknown;
    readonly LogConfig?: unknown;
  };
}

interface EstatisticasBrutas {
  readonly cpu_stats?: {
    readonly cpu_usage?: { readonly total_usage?: number; readonly percpu_usage?: number[] };
    readonly system_cpu_usage?: number;
    readonly online_cpus?: number;
  };
  readonly memory_stats?: {
    readonly usage?: number;
    readonly stats?: Readonly<Record<string, number>>;
  };
}

interface UsoDisco {
  readonly Volumes?: readonly {
    readonly Name: string;
    readonly UsageData?: { readonly Size?: number } | null;
  }[];
}

export function requisitarPorSocket(socket: string): RequisitarDocker {
  return (pedido) =>
    new Promise<RespostaDocker>((resolver, rejeitar) => {
      const corpo = pedido.corpo === undefined ? undefined : JSON.stringify(pedido.corpo);
      const requisicao = request(
        {
          socketPath: socket,
          path: pedido.caminho,
          method: pedido.metodo,
          headers: {
            host: 'docker',
            ...pedido.cabecalhos,
            ...(corpo === undefined
              ? {}
              : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(corpo) }),
          },
          timeout: pedido.tempoLimiteMs,
        },
        (resposta) => {
          const partes: Buffer[] = [];
          resposta.on('data', (parte: Buffer) => partes.push(parte));
          resposta.on('end', () => {
            resolver({
              status: resposta.statusCode ?? 0,
              corpo: Buffer.concat(partes).toString('utf8'),
            });
          });
          resposta.on('error', rejeitar);
        },
      );
      requisicao.on('timeout', () => {
        requisicao.destroy(new Error(`tempo esgotado (${pedido.tempoLimiteMs} ms)`));
      });
      requisicao.on('error', rejeitar);
      requisicao.end(corpo);
    });
}

export function nomeContainer(resumo: Pick<ResumoContainer, 'Names' | 'Id'>): string {
  const nome = resumo.Names?.[0];
  return nome === undefined ? resumo.Id : nome.replace(/^\//, '');
}

function filtros(valor: Record<string, string[]>): string {
  return encodeURIComponent(JSON.stringify(valor));
}

export class ClienteDocker implements FonteRecursos {
  private readonly requisitar: RequisitarDocker;
  private readonly tempoLimiteMs: number;
  private prefixo: Promise<string> | undefined;

  constructor(private readonly opcoes: OpcoesClienteDocker) {
    this.requisitar = opcoes.requisitar ?? requisitarPorSocket(opcoes.socket);
    this.tempoLimiteMs = opcoes.tempoLimiteMs ?? TEMPO_LIMITE_DOCKER_MS;
  }

  versaoApi(): Promise<string> {
    this.prefixo ??= this.negociarVersao().catch((erro: unknown) => {
      this.prefixo = undefined;
      throw erro;
    });
    return this.prefixo;
  }

  async ping(): Promise<boolean> {
    const resposta = await this.enviar('GET', '/_ping');
    return resposta.status === 200;
  }

  async listarContainers(rede: string): Promise<ContainerRede[]> {
    const lista = await this.obter<ResumoContainer[]>(
      `/containers/json?filters=${filtros({ network: [rede] })}`,
    );
    return lista.map((resumo) => ({
      id: resumo.Id,
      nome: nomeContainer(resumo),
      rotulos: { ...resumo.Labels },
    }));
  }

  listarReplicas(): Promise<ResumoContainer[]> {
    return this.obter<ResumoContainer[]>(
      `/containers/json?all=true&filters=${filtros({ label: [`${ROTULO_REPLICA}=true`] })}`,
    );
  }

  async estatisticas(id: string): Promise<EstatisticasContainer> {
    const bruto = await this.obter<EstatisticasBrutas>(
      `/containers/${encodeURIComponent(id)}/stats?stream=false&one-shot=true`,
    );
    const cpu = bruto.cpu_stats;
    const memoria = bruto.memory_stats;
    return {
      cpuTotal: cpu?.cpu_usage?.total_usage,
      cpuSistema: cpu?.system_cpu_usage,
      cpusOnline: cpu?.online_cpus ?? cpu?.cpu_usage?.percpu_usage?.length,
      memoriaUso: memoria?.usage,
      memoriaInativa: memoria?.stats?.inactive_file ?? memoria?.stats?.total_inactive_file,
    };
  }

  async volumes(): Promise<VolumeDados[]> {
    const uso = await this.obter<UsoDisco>('/system/df?type=volume');
    return (uso.Volumes ?? []).flatMap((volume) => {
      const tamanho = volume.UsageData?.Size;
      return tamanho === undefined || tamanho < 0
        ? []
        : [{ nome: volume.Name, tamanhoBytes: tamanho }];
    });
  }

  inspecionar(nome: string): Promise<InspecaoContainer> {
    return this.obter<InspecaoContainer>(`/containers/${encodeURIComponent(nome)}/json`);
  }

  async criar(nome: string, corpo: object): Promise<string> {
    const resposta = await this.enviar(
      'POST',
      `/containers/create?name=${encodeURIComponent(nome)}`,
      corpo,
    );
    this.exigir(resposta, [201], `criar o container ${nome}`);
    return (JSON.parse(resposta.corpo) as { Id: string }).Id;
  }

  async iniciar(id: string): Promise<void> {
    const resposta = await this.enviar('POST', `/containers/${encodeURIComponent(id)}/start`);
    this.exigir(resposta, [204, 304], `iniciar o container ${id}`);
  }

  async parar(id: string, segundos = TEMPO_PARADA_S): Promise<void> {
    const resposta = await this.enviar(
      'POST',
      `/containers/${encodeURIComponent(id)}/stop?t=${segundos}`,
      undefined,
      this.tempoLimiteMs + segundos * 1000,
    );
    this.exigir(resposta, [204, 304], `parar o container ${id}`);
  }

  async remover(id: string): Promise<void> {
    const resposta = await this.enviar(
      'DELETE',
      `/containers/${encodeURIComponent(id)}?force=true`,
    );
    this.exigir(resposta, [204], `remover o container ${id}`);
  }

  private async negociarVersao(): Promise<string> {
    const resposta = await this.chamar('GET', '/version');
    this.exigir(resposta, [200], 'consultar a versão da API do Docker');
    const versao = (JSON.parse(resposta.corpo) as { ApiVersion?: unknown }).ApiVersion;
    if (typeof versao !== 'string' || versao === '') {
      throw new ErroDocker(resposta.status, 'O Docker não informou a versão da API');
    }
    return `/v${versao}`;
  }

  private async obter<T>(caminho: string): Promise<T> {
    const resposta = await this.enviar('GET', caminho);
    this.exigir(resposta, [200], `consultar ${caminho.split('?')[0] ?? caminho}`);
    return JSON.parse(resposta.corpo) as T;
  }

  private async enviar(
    metodo: PedidoDocker['metodo'],
    caminho: string,
    corpo?: unknown,
    tempoLimiteMs = this.tempoLimiteMs,
  ): Promise<RespostaDocker> {
    const prefixo = await this.versaoApi();
    return this.chamar(metodo, `${prefixo}${caminho}`, corpo, tempoLimiteMs);
  }

  private async chamar(
    metodo: PedidoDocker['metodo'],
    caminho: string,
    corpo?: unknown,
    tempoLimiteMs = this.tempoLimiteMs,
  ): Promise<RespostaDocker> {
    try {
      return await this.requisitar({
        metodo,
        caminho,
        cabecalhos: cabecalhosRastreados(),
        tempoLimiteMs,
        ...(corpo === undefined ? {} : { corpo }),
      });
    } catch (erro) {
      throw new ErroDocker(
        0,
        `API do Docker indisponível em ${this.opcoes.socket}: ${erro instanceof Error ? erro.message : String(erro)}`,
        { cause: erro },
      );
    }
  }

  private exigir(resposta: RespostaDocker, aceitos: readonly number[], operacao: string): void {
    if (aceitos.includes(resposta.status)) {
      return;
    }
    let detalhe = resposta.corpo.trim();
    try {
      const mensagem = (JSON.parse(resposta.corpo) as { message?: unknown }).message;
      if (typeof mensagem === 'string') {
        detalhe = mensagem;
      }
    } catch {
      detalhe = resposta.corpo.trim();
    }
    throw new ErroDocker(
      resposta.status,
      `Falha ao ${operacao} (${resposta.status})${detalhe === '' ? '' : `: ${detalhe}`}`,
    );
  }
}

export class VerificadorDocker {
  readonly nome = 'docker';

  constructor(private readonly cliente: Pick<ClienteDocker, 'ping'>) {}

  async verificar(): Promise<boolean> {
    return this.cliente.ping();
  }
}
