import { describe, expect, it } from 'vitest';
import { ESTADO_INICIAL, registrarAcao } from '../../../../src/domain/estado-governanca.js';
import { decidirCache } from '../../../../src/domain/regras/cache.js';

const AGORA = new Date('2026-12-06T12:00:00.000Z');
const PARAMETROS = {
  acertoMinimo: 0.3,
  acertoMaximo: 0.8,
  janela: '5m',
  consultasMinimas: 20,
  intervaloMinimoMs: 300_000,
  ttlMinimoMs: 5_000,
  ttlMaximoMs: 600_000,
  maximoLimite: 5_000,
};

function comCache(ttlMs: number, maximo: number) {
  return { ...ESTADO_INICIAL, cache: { ttlMs, maximo } };
}

describe('regra cache-recomendacoes', () => {
  it.each([
    ['sem série', { acertos: undefined, consultas: undefined }],
    ['sem consultas', { acertos: 0, consultas: 0 }],
  ])('fica sem dados com %s', (_caso, medicao) => {
    expect(decidirCache(medicao, ESTADO_INICIAL, PARAMETROS, AGORA)).toMatchObject({
      resultado: 'sem_dados',
    });
  });

  it('exige o mínimo de consultas', () => {
    const decisao = decidirCache({ acertos: 0, consultas: 19 }, ESTADO_INICIAL, PARAMETROS, AGORA);
    expect(decisao).toMatchObject({ resultado: 'nao_acionada' });
    expect(decisao.motivo).toContain('mínimo 20');
  });

  it('respeita o intervalo mínimo entre ajustes', () => {
    const estado = registrarAcao(
      ESTADO_INICIAL,
      'cache-recomendacoes',
      new Date(AGORA.getTime() - 60_000),
    );
    expect(decidirCache({ acertos: 0, consultas: 100 }, estado, PARAMETROS, AGORA)).toMatchObject({
      resultado: 'nao_acionada',
    });
    const vencido = registrarAcao(
      ESTADO_INICIAL,
      'cache-recomendacoes',
      new Date(AGORA.getTime() - 300_001),
    );
    expect(decidirCache({ acertos: 0, consultas: 100 }, vencido, PARAMETROS, AGORA)).toMatchObject({
      tipo: 'agir',
    });
  });

  it('dobra o TTL com acerto abaixo de 30% (sem série de acertos conta zero)', () => {
    const decisao = decidirCache(
      { acertos: undefined, consultas: 40 },
      ESTADO_INICIAL,
      PARAMETROS,
      AGORA,
    );
    expect(decisao).toMatchObject({
      tipo: 'agir',
      acao: 'aumentar-ttl-cache',
      medicao: { valor: 0, acertos: 0, consultas: 40, janela: '5m', limite: 0.3 },
      antes: { cache: { ttlMs: 60_000, maximo: 500 } },
      alteracao: { cache: { ttlMs: 120_000, maximo: 500 } },
    });
  });

  it('limita o TTL ao teto', () => {
    const decisao = decidirCache(
      { acertos: 1, consultas: 40 },
      comCache(400_000, 500),
      PARAMETROS,
      AGORA,
    );
    expect(decisao).toMatchObject({ alteracao: { cache: { ttlMs: 600_000, maximo: 500 } } });
  });

  it('com o TTL no teto dobra a capacidade até o limite', () => {
    expect(
      decidirCache({ acertos: 1, consultas: 40 }, comCache(600_000, 500), PARAMETROS, AGORA),
    ).toMatchObject({
      acao: 'aumentar-capacidade-cache',
      alteracao: { cache: { ttlMs: 600_000, maximo: 1_000 } },
    });
    expect(
      decidirCache({ acertos: 1, consultas: 40 }, comCache(600_000, 4_000), PARAMETROS, AGORA),
    ).toMatchObject({ alteracao: { cache: { maximo: 5_000 } } });
  });

  it('não age com TTL e capacidade nos tetos', () => {
    const decisao = decidirCache(
      { acertos: 1, consultas: 40 },
      comCache(600_000, 5_000),
      PARAMETROS,
      AGORA,
    );
    expect(decisao).toMatchObject({ resultado: 'nao_acionada', relevante: true });
  });

  it('reduz o TTL pela metade com acerto acima de 80%, até o piso', () => {
    expect(
      decidirCache({ acertos: 90, consultas: 100 }, ESTADO_INICIAL, PARAMETROS, AGORA),
    ).toMatchObject({
      acao: 'reduzir-ttl-cache',
      medicao: { valor: 0.9, limite: 0.8 },
      alteracao: { cache: { ttlMs: 30_000, maximo: 500 } },
    });
    expect(
      decidirCache({ acertos: 90, consultas: 100 }, comCache(7_000, 500), PARAMETROS, AGORA),
    ).toMatchObject({ alteracao: { cache: { ttlMs: 5_000 } } });
  });

  it('não reduz o TTL que já está no piso', () => {
    expect(
      decidirCache({ acertos: 90, consultas: 100 }, comCache(5_000, 500), PARAMETROS, AGORA),
    ).toMatchObject({ resultado: 'nao_acionada', relevante: true });
  });

  it.each([0.3, 0.5, 0.8])('não age com acerto de %s (dentro da faixa)', (taxa) => {
    expect(
      decidirCache({ acertos: taxa * 100, consultas: 100 }, ESTADO_INICIAL, PARAMETROS, AGORA),
    ).toMatchObject({ resultado: 'nao_acionada', relevante: false });
  });
});
