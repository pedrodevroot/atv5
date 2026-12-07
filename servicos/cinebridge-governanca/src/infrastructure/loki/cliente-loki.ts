import type { PedidoExclusaoLogs, RotacaoLogs } from '../../application/ports/rotacao-logs.js';
import { cabecalhosRastreados, type FuncaoFetch } from '../prometheus/cliente-prometheus.js';

export interface OpcoesClienteLoki {
  readonly url: string;
  readonly tempoLimiteMs?: number;
  readonly fetch?: FuncaoFetch;
}

export const CAMINHO_EXCLUSAO = '/loki/api/v1/delete';

export class ErroLoki extends Error {
  constructor(mensagem: string, opcoes?: { cause?: unknown }) {
    super(mensagem, opcoes);
    this.name = 'ErroLoki';
  }
}

export function segundosUnix(data: Date): number {
  return Math.floor(data.getTime() / 1000);
}

export class ClienteLoki implements RotacaoLogs {
  private readonly tempoLimiteMs: number;
  private readonly buscar: FuncaoFetch;

  constructor(private readonly opcoes: OpcoesClienteLoki) {
    this.tempoLimiteMs = opcoes.tempoLimiteMs ?? 10_000;
    this.buscar = opcoes.fetch ?? ((url, init) => fetch(url, init));
  }

  async solicitarExclusao(pedido: PedidoExclusaoLogs): Promise<void> {
    const parametros = new URLSearchParams({
      query: pedido.seletor,
      start: String(segundosUnix(pedido.inicio)),
      end: String(segundosUnix(pedido.fim)),
    });
    let resposta: Response;
    try {
      resposta = await this.buscar(
        `${this.opcoes.url}${CAMINHO_EXCLUSAO}?${parametros.toString()}`,
        {
          method: 'POST',
          headers: cabecalhosRastreados(),
          signal: AbortSignal.timeout(this.tempoLimiteMs),
        },
      );
    } catch (erro) {
      throw new ErroLoki(
        `Loki indisponível em ${this.opcoes.url}: ${erro instanceof Error ? erro.message : String(erro)}`,
        { cause: erro },
      );
    }
    if (!resposta.ok) {
      const detalhe = await resposta.text().catch(() => '');
      throw new ErroLoki(
        `Loki recusou o pedido de exclusão (${resposta.status})${detalhe === '' ? '' : `: ${detalhe.trim()}`}`,
      );
    }
  }
}
