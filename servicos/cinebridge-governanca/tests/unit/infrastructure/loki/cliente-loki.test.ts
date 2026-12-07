import { describe, expect, it } from 'vitest';
import {
  ClienteLoki,
  ErroLoki,
  segundosUnix,
} from '../../../../src/infrastructure/loki/cliente-loki.js';
import type { FuncaoFetch } from '../../../../src/infrastructure/prometheus/cliente-prometheus.js';

const PEDIDO = {
  seletor: '{servico=~".+"}',
  inicio: new Date('2026-11-29T12:00:00.000Z'),
  fim: new Date('2026-12-05T12:00:00.000Z'),
};

function montar(responder: () => Promise<Response>) {
  const chamadas: { url: string; opcoes: RequestInit }[] = [];
  const buscar: FuncaoFetch = (url, opcoes) => {
    chamadas.push({ url, opcoes });
    return responder();
  };
  return { cliente: new ClienteLoki({ url: 'http://loki:3100', fetch: buscar }), chamadas };
}

describe('ClienteLoki', () => {
  it('converte datas em segundos unix', () => {
    expect(segundosUnix(new Date('1970-01-01T00:00:01.900Z'))).toBe(1);
  });

  it('pede a exclusão com POST na API de delete', async () => {
    const { cliente, chamadas } = montar(async () => new Response(null, { status: 204 }));
    await cliente.solicitarExclusao(PEDIDO);
    const url = new URL(chamadas[0]?.url ?? '');
    expect(url.origin + url.pathname).toBe('http://loki:3100/loki/api/v1/delete');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      query: '{servico=~".+"}',
      start: String(segundosUnix(PEDIDO.inicio)),
      end: String(segundosUnix(PEDIDO.fim)),
    });
    expect(chamadas[0]?.opcoes.method).toBe('POST');
  });

  it('recusa resposta de erro com o detalhe', async () => {
    await expect(
      montar(
        async () => new Response('deletion disabled', { status: 400 }),
      ).cliente.solicitarExclusao(PEDIDO),
    ).rejects.toThrow('Loki recusou o pedido de exclusão (400): deletion disabled');
    await expect(
      montar(async () => new Response('', { status: 500 })).cliente.solicitarExclusao(PEDIDO),
    ).rejects.toThrow(/\(500\)$/);
  });

  it('informa o Loki indisponível', async () => {
    await expect(
      montar(() => Promise.reject(new Error('ECONNREFUSED'))).cliente.solicitarExclusao(PEDIDO),
    ).rejects.toBeInstanceOf(ErroLoki);
    await expect(
      montar(async () => {
        const motivo: unknown = 'falhou';
        throw motivo;
      }).cliente.solicitarExclusao(PEDIDO),
    ).rejects.toThrow('falhou');
  });

  it('usa o fetch global por padrão', () => {
    expect(new ClienteLoki({ url: 'http://x' })).toBeInstanceOf(ClienteLoki);
  });
});
