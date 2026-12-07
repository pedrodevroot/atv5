import { describe, expect, it } from 'vitest';
import { criarRegistroEstrategias, criarRegistroFabricas } from '../../../../src/container.js';
import {
  METRICA_RECOMENDACAO_PRECISAO,
  calcularPrecisaoPorEstrategia,
  medirPrecisao,
  registrarMedidorPrecisao,
} from '../../../../src/infrastructure/metricas/precisao-recomendacao.js';
import { CaixaMensagensMemoria } from '../../../../src/infrastructure/notifications/canais-simulados.js';
import { criarMetricas } from '../../../../src/infrastructure/observabilidade/metricas.js';
import { valorMetrica as valor } from '../observabilidade/apoio-metricas.js';

function opcoes() {
  return {
    estrategias: criarRegistroEstrategias(),
    fabricas: criarRegistroFabricas({ caixa: new CaixaMensagensMemoria() }),
    amostraProfissionais: 300,
    amostraProjetos: 3,
  };
}

describe('precisão das recomendações', () => {
  it('calcula a precisão das estratégias do registro mais o recomendador do tipo', () => {
    const resultado = calcularPrecisaoPorEstrategia(opcoes());

    expect(Object.keys(resultado.precisoes).sort()).toEqual([
      'filtragem-colaborativa',
      'recomendador-do-tipo',
      'regras-orcamento',
      'similaridade-cosseno',
    ]);
    for (const precisao of Object.values(resultado.precisoes)) {
      expect(precisao).toBeGreaterThanOrEqual(0);
      expect(precisao).toBeLessThanOrEqual(1);
    }
  });

  it('é determinística: duas medições dão os mesmos valores', () => {
    expect(calcularPrecisaoPorEstrategia(opcoes()).precisoes).toEqual(
      calcularPrecisaoPorEstrategia(opcoes()).precisoes,
    );
  });

  it('mede a duração com o relógio informado', () => {
    const tempos = [100, 350];

    const resultado = calcularPrecisaoPorEstrategia(opcoes(), () => tempos.shift() ?? 0);

    expect(resultado.duracaoMs).toBe(250);
  });

  it('publica uma série por estratégia no gauge', async () => {
    const metricas = criarMetricas({ servico: 'cinebridge-api' });
    const medidor = registrarMedidorPrecisao(metricas);

    const resultado = medirPrecisao(medidor, opcoes());

    for (const [estrategia, precisao] of Object.entries(resultado.precisoes)) {
      expect(await valor(metricas, METRICA_RECOMENDACAO_PRECISAO, { estrategia })).toBe(precisao);
    }
  });
});
