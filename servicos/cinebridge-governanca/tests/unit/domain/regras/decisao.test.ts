import { describe, expect, it } from 'vitest';
import {
  formatarNumero,
  naoAcionada,
  semDados,
  valido,
} from '../../../../src/domain/regras/decisao.js';

describe('apoio das decisões', () => {
  it('cria decisões de não agir', () => {
    expect(semDados('x')).toEqual({
      tipo: 'ignorar',
      resultado: 'sem_dados',
      motivo: 'x',
      relevante: false,
    });
    expect(naoAcionada('y')).toMatchObject({ resultado: 'nao_acionada', relevante: false });
    expect(naoAcionada('y', true).relevante).toBe(true);
  });

  it('aceita só números finitos', () => {
    expect(valido(1)).toBe(true);
    expect(valido(undefined)).toBe(false);
    expect(valido(Number.NaN)).toBe(false);
    expect(valido(Number.POSITIVE_INFINITY)).toBe(false);
  });

  it('formata números com vírgula decimal', () => {
    expect(formatarNumero(2.3149)).toBe('2,315');
    expect(formatarNumero(2)).toBe('2');
  });
});
