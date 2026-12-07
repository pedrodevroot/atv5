import { describe, expect, it } from 'vitest';
import {
  amostrasEsperadas,
  coberturaSuficiente,
  duracaoEmMs,
} from '../../../src/domain/duracao.js';

describe('duracaoEmMs', () => {
  it.each([
    ['500ms', 500],
    ['15s', 15_000],
    ['5m', 300_000],
    ['1h', 3_600_000],
    ['7d', 604_800_000],
    ['1w', 604_800_000],
    ['1y', 31_536_000_000],
  ])('converte %s', (texto, esperado) => {
    expect(duracaoEmMs(texto)).toBe(esperado);
  });

  it.each(['', '5', 'm', '1h30m', '-1s', '2x'])('recusa %j', (texto) => {
    expect(() => duracaoEmMs(texto)).toThrow('Duração inválida');
  });
});

describe('cobertura da subconsulta', () => {
  it('calcula as amostras esperadas da janela', () => {
    expect(amostrasEsperadas('5m', '15s')).toBe(20);
    expect(amostrasEsperadas('10m', '30s')).toBe(20);
  });

  it.each([
    [18, true],
    [20, true],
    [17, false],
    [0, false],
  ])('com %i de 20 amostras a cobertura é %s', (amostras, esperado) => {
    expect(coberturaSuficiente(amostras, '5m', '15s')).toBe(esperado);
  });

  it('arredonda a exigência para janelas curtas do demo', () => {
    expect(coberturaSuficiente(4, '1m', '15s')).toBe(true);
    expect(coberturaSuficiente(3, '1m', '15s')).toBe(false);
  });
});
