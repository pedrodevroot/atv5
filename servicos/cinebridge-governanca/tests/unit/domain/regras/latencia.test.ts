import { describe, expect, it } from 'vitest';
import { ESTADO_INICIAL } from '../../../../src/domain/estado-governanca.js';
import { decidirLatencia } from '../../../../src/domain/regras/latencia.js';

const PARAMETROS = {
  limiteS: 2,
  janela: '5m',
  passo: '15s',
  estrategiaRapida: 'regras-orcamento',
};

describe('regra latencia-recomendador', () => {
  it.each([
    ['sem mínimo', { minimo: undefined, amostras: 20 }],
    ['sem contagem', { minimo: 3, amostras: undefined }],
    ['contagem zero', { minimo: 3, amostras: 0 }],
    ['NaN', { minimo: Number.NaN, amostras: 20 }],
  ])('fica sem dados com %s', (_caso, medicao) => {
    expect(decidirLatencia(medicao, ESTADO_INICIAL, PARAMETROS)).toMatchObject({
      tipo: 'ignorar',
      resultado: 'sem_dados',
    });
  });

  it.each([
    ['cobertura insuficiente', { minimo: 3, amostras: 17 }, 'Cobertura insuficiente'],
    ['abaixo do limite', { minimo: 1.5, amostras: 20 }, 'dentro do limite'],
    ['igual ao limite', { minimo: 2, amostras: 20 }, 'dentro do limite'],
  ])('não aciona com %s', (_caso, medicao, motivo) => {
    const decisao = decidirLatencia(medicao, ESTADO_INICIAL, PARAMETROS);
    expect(decisao).toMatchObject({ tipo: 'ignorar', resultado: 'nao_acionada' });
    expect(decisao.motivo).toContain(motivo);
  });

  it('não repete a troca quando a principal já é a estratégia rápida', () => {
    const estado = { ...ESTADO_INICIAL, estrategiaPrincipal: 'regras-orcamento' };
    expect(decidirLatencia({ minimo: 3, amostras: 20 }, estado, PARAMETROS)).toMatchObject({
      resultado: 'nao_acionada',
    });
  });

  it('alterna para a estratégia rápida acima de 2 s durante toda a janela', () => {
    const decisao = decidirLatencia({ minimo: 2.31, amostras: 20 }, ESTADO_INICIAL, PARAMETROS);
    expect(decisao).toEqual({
      tipo: 'agir',
      acao: 'alternar-estrategia',
      motivo:
        'Latência média do recomendador principal acima de 2 s em todas as amostras de 5m (mínima 2,31 s)',
      descricao: 'Auditoria: estratégia principal alterada para regras-orcamento',
      medicao: { valor: 2.31, limite: 2, janela: '5m', amostras: 20 },
      antes: { estrategiaPrincipal: null },
      depois: { estrategiaPrincipal: 'regras-orcamento' },
      alteracao: { estrategiaPrincipal: 'regras-orcamento' },
    });
  });
});
