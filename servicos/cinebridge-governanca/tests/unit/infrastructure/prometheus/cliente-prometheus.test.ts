import { describe, expect, it } from 'vitest';
import {
  ClientePrometheus,
  ErroPrometheus,
  VerificadorPrometheus,
  converterVetor,
  type FuncaoFetch,
} from '../../../../src/infrastructure/prometheus/cliente-prometheus.js';
import {
  TRACEPARENT_AMOSTRADO,
  iniciarRastreamentoEmMemoria,
} from '../observabilidade/apoio-rastreamento.js';
import { executarComSpan } from '../../../../src/infrastructure/observabilidade/rastreamento.js';

function resposta(corpo: unknown, status = 200): Response {
  return new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status });
}

function vetor(result: { metric?: Record<string, string>; value?: [number, string] }[]) {
  return { status: 'success', data: { resultType: 'vector', result } };
}

function montar(responder: (url: string, opcoes: RequestInit) => Promise<Response>) {
  const chamadas: { url: string; opcoes: RequestInit }[] = [];
  const buscar: FuncaoFetch = (url, opcoes) => {
    chamadas.push({ url, opcoes });
    return responder(url, opcoes);
  };
  const cliente = new ClientePrometheus({
    url: 'http://prometheus:9090',
    tempoLimiteMs: 50,
    fetch: buscar,
  });
  return { cliente, chamadas };
}

describe('converterVetor', () => {
  it('converte as amostras e descarta NaN', () => {
    expect(
      converterVetor(
        vetor([
          { metric: { servico: 'a' }, value: [1, '1.5'] },
          { metric: {}, value: [1, 'NaN'] },
          { value: [1, '+Inf'] },
          { metric: { servico: 'b' } },
        ]),
      ),
    ).toEqual([{ rotulos: { servico: 'a' }, valor: 1.5 }]);
  });

  it('aceita vetor sem resultado', () => {
    expect(converterVetor({ status: 'success', data: { resultType: 'vector' } })).toEqual([]);
  });

  it('recusa erro do Prometheus e resultado que não é vetor', () => {
    expect(() => converterVetor({ status: 'error', error: 'parse error' })).toThrow('parse error');
    expect(() => converterVetor({ status: 'error' })).toThrow('sem detalhe');
    expect(() => converterVetor({ status: 'success', data: { resultType: 'matrix' } })).toThrow(
      'matrix',
    );
    expect(() => converterVetor({ status: 'success' })).toThrow('ausente');
  });
});

describe('ClientePrometheus', () => {
  it('consulta /api/v1/query com a expressão codificada', async () => {
    const { cliente, chamadas } = montar(async () =>
      resposta(vetor([{ metric: {}, value: [1, '2'] }])),
    );
    await expect(cliente.consultar('sum(x{a="b"})')).resolves.toEqual([{ rotulos: {}, valor: 2 }]);
    expect(chamadas[0]?.url).toBe(
      `http://prometheus:9090/api/v1/query?query=${encodeURIComponent('sum(x{a="b"})')}`,
    );
  });

  it('devolve vetor vazio', async () => {
    const { cliente } = montar(async () => resposta(vetor([])));
    await expect(cliente.consultar('x')).resolves.toEqual([]);
  });

  it('propaga o traceparent do span ativo', async () => {
    const { rastreamento } = iniciarRastreamentoEmMemoria();
    try {
      const { cliente, chamadas } = montar(async () => resposta(vetor([])));
      await executarComSpan('teste', {}, () => cliente.consultar('x'));
      const cabecalhos = chamadas[0]?.opcoes.headers as Record<string, string>;
      expect(cabecalhos.traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
      expect(cabecalhos.traceparent).not.toBe(TRACEPARENT_AMOSTRADO);
    } finally {
      await rastreamento.encerrar();
    }
  });

  it('transforma erro HTTP, corpo inválido e erro de consulta em ErroPrometheus', async () => {
    await expect(
      montar(async () => resposta({ status: 'error', error: 'bad_data' }, 400)).cliente.consultar(
        'x',
      ),
    ).rejects.toThrow('bad_data');
    await expect(montar(async () => resposta({}, 503)).cliente.consultar('x')).rejects.toThrow(
      'Prometheus respondeu 503',
    );
    await expect(
      montar(async () => resposta('<html>', 502)).cliente.consultar('x'),
    ).rejects.toBeInstanceOf(ErroPrometheus);
  });

  it('informa tempo esgotado e indisponibilidade', async () => {
    const espera = montar(
      (_url, opcoes) =>
        new Promise<Response>((_resolver, rejeitar) => {
          opcoes.signal?.addEventListener('abort', () => {
            rejeitar(opcoes.signal?.reason as Error);
          });
        }),
    );
    await expect(espera.cliente.consultar('x')).rejects.toThrow('tempo esgotado (50 ms)');
    await expect(
      montar(() => Promise.reject(new Error('ECONNREFUSED'))).cliente.consultar('x'),
    ).rejects.toThrow('ECONNREFUSED');
    await expect(
      montar(async () => {
        const motivo: unknown = 'texto';
        throw motivo;
      }).cliente.consultar('x'),
    ).rejects.toThrow('texto');
  });

  it('verifica a prontidão em /-/ready', async () => {
    const { cliente, chamadas } = montar(async () => resposta('ok'));
    const verificador = new VerificadorPrometheus(cliente);
    expect(verificador.nome).toBe('prometheus');
    await expect(verificador.verificar()).resolves.toBe(true);
    expect(chamadas[0]?.url).toBe('http://prometheus:9090/-/ready');
    await expect(
      new VerificadorPrometheus(montar(async () => resposta('', 503)).cliente).verificar(),
    ).resolves.toBe(false);
  });

  it('usa o fetch global por padrão', () => {
    expect(new ClientePrometheus({ url: 'http://x' })).toBeInstanceOf(ClientePrometheus);
  });
});
