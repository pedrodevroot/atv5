import { describe, expect, it } from 'vitest';
import {
  ESTADO_INICIAL,
  aplicarAlteracao,
  chaveAcao,
  definirValoresIniciais,
  intervaloVencido,
  registrarAcao,
} from '../../../src/domain/estado-governanca.js';

const AGORA = new Date('2026-12-06T12:00:00.000Z');

describe('estado da governança', () => {
  it('começa na revisão 0 sem estratégia principal e com os padrões do api', () => {
    expect(ESTADO_INICIAL).toEqual({
      revisao: 0,
      estrategiaPrincipal: null,
      cache: { ttlMs: 60_000, maximo: 500 },
      rastreamento: { amostragem: 1 },
      ultimaAcao: {},
    });
  });

  it('monta a chave da última ação por regra ou regra:alvo', () => {
    expect(chaveAcao('cache-recomendacoes')).toBe('cache-recomendacoes');
    expect(chaveAcao('escala-horizontal', 'cinebridge-api')).toBe(
      'escala-horizontal:cinebridge-api',
    );
  });

  it('aplica a alteração incrementando a revisão sem mexer no resto', () => {
    const estrategia = aplicarAlteracao(ESTADO_INICIAL, {
      estrategiaPrincipal: 'regras-orcamento',
    });
    expect(estrategia).toMatchObject({ revisao: 1, estrategiaPrincipal: 'regras-orcamento' });
    expect(estrategia.cache).toEqual(ESTADO_INICIAL.cache);

    const cache = aplicarAlteracao(estrategia, { cache: { ttlMs: 120_000, maximo: 500 } });
    expect(cache).toMatchObject({ revisao: 2, cache: { ttlMs: 120_000 } });

    const amostragem = aplicarAlteracao(cache, { rastreamento: { amostragem: 0.5 } });
    expect(amostragem).toMatchObject({
      revisao: 3,
      estrategiaPrincipal: 'regras-orcamento',
      rastreamento: { amostragem: 0.5 },
    });
  });

  it('registra o instante da ação', () => {
    const estado = registrarAcao(ESTADO_INICIAL, 'cache-recomendacoes', AGORA);
    expect(estado.ultimaAcao).toEqual({ 'cache-recomendacoes': AGORA.toISOString() });
    expect(estado.revisao).toBe(0);
  });

  it('confere o intervalo mínimo desde a última ação', () => {
    const estado = registrarAcao(ESTADO_INICIAL, 'x', new Date(AGORA.getTime() - 60_000));
    expect(intervaloVencido(estado, 'x', AGORA, 30_000)).toBe(true);
    expect(intervaloVencido(estado, 'x', AGORA, 60_000)).toBe(false);
    expect(intervaloVencido(estado, 'outra', AGORA, 60_000)).toBe(true);
    expect(intervaloVencido({ ...estado, ultimaAcao: { x: 'invalida' } }, 'x', AGORA, 1)).toBe(
      true,
    );
  });

  it('usa os valores informados pelo api apenas enquanto não há revisão própria', () => {
    const lido = definirValoresIniciais(ESTADO_INICIAL, {
      ttlMs: 30_000,
      maximo: 200,
      amostragem: 0.8,
    });
    expect(lido).toMatchObject({
      cache: { ttlMs: 30_000, maximo: 200 },
      rastreamento: { amostragem: 0.8 },
    });

    expect(definirValoresIniciais(ESTADO_INICIAL, {})).toEqual(ESTADO_INICIAL);

    const comRevisao = { ...ESTADO_INICIAL, revisao: 2 };
    expect(definirValoresIniciais(comRevisao, { ttlMs: 1_000 })).toBe(comRevisao);
  });
});
