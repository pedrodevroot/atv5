import { context, propagation } from '@opentelemetry/api';
import type {
  AmostraMetrica,
  ConsultaMetricas,
} from '../../application/ports/consulta-metricas.js';

export type FuncaoFetch = (url: string, opcoes: RequestInit) => Promise<Response>;

export interface OpcoesClientePrometheus {
  readonly url: string;
  readonly tempoLimiteMs?: number;
  readonly fetch?: FuncaoFetch;
}

export const TEMPO_LIMITE_PADRAO_MS = 10_000;

export class ErroPrometheus extends Error {
  constructor(mensagem: string, opcoes?: { cause?: unknown }) {
    super(mensagem, opcoes);
    this.name = 'ErroPrometheus';
  }
}

interface AmostraVetor {
  readonly metric?: Record<string, string>;
  readonly value?: readonly [number, string];
}

interface RespostaConsulta {
  readonly status?: string;
  readonly error?: string;
  readonly data?: { readonly resultType?: string; readonly result?: readonly AmostraVetor[] };
}

export function cabecalhosRastreados(): Record<string, string> {
  const cabecalhos: Record<string, string> = {};
  propagation.inject(context.active(), cabecalhos);
  return cabecalhos;
}

export function converterVetor(resposta: RespostaConsulta): AmostraMetrica[] {
  if (resposta.status !== 'success') {
    throw new ErroPrometheus(
      `Consulta recusada pelo Prometheus: ${resposta.error ?? 'sem detalhe'}`,
    );
  }
  if (resposta.data?.resultType !== 'vector') {
    throw new ErroPrometheus(
      `Resultado inesperado do Prometheus: ${resposta.data?.resultType ?? 'ausente'}`,
    );
  }
  return (resposta.data.result ?? []).flatMap((amostra) => {
    const valor = Number(amostra.value?.[1]);
    return Number.isFinite(valor) ? [{ rotulos: { ...amostra.metric }, valor }] : [];
  });
}

export class ClientePrometheus implements ConsultaMetricas {
  private readonly tempoLimiteMs: number;
  private readonly buscar: FuncaoFetch;

  constructor(private readonly opcoes: OpcoesClientePrometheus) {
    this.tempoLimiteMs = opcoes.tempoLimiteMs ?? TEMPO_LIMITE_PADRAO_MS;
    this.buscar = opcoes.fetch ?? ((url, init) => fetch(url, init));
  }

  async consultar(promql: string): Promise<AmostraMetrica[]> {
    const url = `${this.opcoes.url}/api/v1/query?query=${encodeURIComponent(promql)}`;
    const resposta = await this.requisitar(url);
    let corpo: RespostaConsulta;
    try {
      corpo = (await resposta.json()) as RespostaConsulta;
    } catch (erro) {
      throw new ErroPrometheus('Resposta do Prometheus não é JSON', { cause: erro });
    }
    if (!resposta.ok && corpo.status !== 'error') {
      throw new ErroPrometheus(`Prometheus respondeu ${resposta.status}`);
    }
    return converterVetor(corpo);
  }

  async disponivel(): Promise<boolean> {
    const resposta = await this.requisitar(`${this.opcoes.url}/-/ready`);
    return resposta.ok;
  }

  private async requisitar(url: string): Promise<Response> {
    try {
      return await this.buscar(url, {
        headers: { accept: 'application/json', ...cabecalhosRastreados() },
        signal: AbortSignal.timeout(this.tempoLimiteMs),
      });
    } catch (erro) {
      const motivo =
        erro instanceof Error && (erro.name === 'TimeoutError' || erro.name === 'AbortError')
          ? `tempo esgotado (${this.tempoLimiteMs} ms)`
          : erro instanceof Error
            ? erro.message
            : String(erro);
      throw new ErroPrometheus(`Prometheus indisponível em ${this.opcoes.url}: ${motivo}`, {
        cause: erro,
      });
    }
  }
}

export class VerificadorPrometheus {
  readonly nome = 'prometheus';

  constructor(private readonly cliente: Pick<ClientePrometheus, 'disponivel'>) {}

  async verificar(): Promise<boolean> {
    return this.cliente.disponivel();
  }
}
