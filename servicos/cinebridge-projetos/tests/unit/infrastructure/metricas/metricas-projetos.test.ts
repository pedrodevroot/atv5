import { describe, expect, it, vi } from 'vitest';
import type {
  MedidasProjetos,
  ResumoMetricasProjetos,
} from '../../../../src/application/ports/medidas-projetos.js';
import {
  METRICA_EQUIPES_FORMADAS,
  METRICA_FORMACAO_EQUIPE_MEDIA,
  METRICA_PROJETOS,
  METRICA_PROJETOS_ATIVOS,
  METRICA_RECEITA_POTENCIAL,
  registrarMedidoresProjetos,
} from '../../../../src/infrastructure/metricas/metricas-projetos.js';
import { criarMetricas } from '../../../../src/infrastructure/observabilidade/metricas.js';
import { valorMetrica } from '../observabilidade/apoio-metricas.js';

const RESUMO: ResumoMetricasProjetos = {
  distribuicao: [
    { genero: 'drama', status: 'CRIADO', total: 2 },
    { genero: 'drama', status: 'FINALIZADO', total: 1 },
    { genero: 'comedia', status: 'EM_ANDAMENTO', total: 4 },
  ],
  ativos: [
    { genero: 'drama', total: 2 },
    { genero: 'comedia', total: 4 },
  ],
  receitaPotencial: [{ genero: 'drama', valor: 12_000.5 }],
  formacaoMediaSegundos: 90,
  equipesFormadas: 1,
};

function montar(resumoMetricas: MedidasProjetos['resumoMetricas']) {
  const metricas = criarMetricas({ servico: 'cinebridge-projetos' });
  const logger = { warn: vi.fn() };
  const medidas = { resumoMetricas: vi.fn(resumoMetricas) };
  registrarMedidoresProjetos(metricas, medidas, logger);
  return { metricas, medidas, logger };
}

describe('registrarMedidoresProjetos', () => {
  it('expõe as cinco métricas de domínio a partir de uma única consulta por coleta', async () => {
    const { metricas, medidas } = montar(() => Promise.resolve(RESUMO));

    await metricas.registro.metrics();

    expect(medidas.resumoMetricas).toHaveBeenCalledTimes(1);
    medidas.resumoMetricas.mockClear();
    expect(await valorMetrica(metricas, METRICA_PROJETOS_ATIVOS, { genero: 'comedia' })).toBe(4);
    expect(
      await valorMetrica(metricas, METRICA_PROJETOS, { genero: 'drama', status: 'FINALIZADO' }),
    ).toBe(1);
    expect(await valorMetrica(metricas, METRICA_FORMACAO_EQUIPE_MEDIA, {})).toBe(90);
    expect(await valorMetrica(metricas, METRICA_EQUIPES_FORMADAS, {})).toBe(1);
    expect(await valorMetrica(metricas, METRICA_RECEITA_POTENCIAL, { genero: 'drama' })).toBe(
      12_000.5,
    );

    medidas.resumoMetricas.mockClear();
    await metricas.registro.metrics();
    expect(medidas.resumoMetricas).toHaveBeenCalledTimes(1);
  });

  it('não publica o tempo médio de formação quando nenhum projeto foi finalizado', async () => {
    const { metricas } = montar(() =>
      Promise.resolve({
        ...RESUMO,
        formacaoMediaSegundos: undefined,
        equipesFormadas: 0,
        receitaPotencial: [],
      }),
    );

    const texto = await metricas.registro.metrics();

    expect(texto).not.toMatch(/^cinebridge_formacao_equipe_segundos_media\{/m);
    expect(texto).toMatch(/^cinebridge_equipes_formadas\{servico="cinebridge-projetos"\} 0$/m);
    expect(texto).not.toMatch(/^cinebridge_receita_potencial_reais\{/m);
  });

  it('mantém os últimos valores e avisa uma vez por coleta quando o banco falha', async () => {
    let falhar = false;
    const { metricas, logger } = montar(() =>
      falhar ? Promise.reject(new Error('banco fora')) : Promise.resolve(RESUMO),
    );
    await metricas.registro.metrics();

    falhar = true;
    const texto = await metricas.registro.metrics();

    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(texto).toContain(
      'cinebridge_projetos_ativos{genero="drama",servico="cinebridge-projetos"} 2',
    );
    expect(await valorMetrica(metricas, METRICA_EQUIPES_FORMADAS, {})).toBe(1);
  });
});
