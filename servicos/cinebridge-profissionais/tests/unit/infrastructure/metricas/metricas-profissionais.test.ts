import { describe, expect, it, vi } from 'vitest';
import type { MedidasProfissionais } from '../../../../src/application/ports/medidas-profissionais.js';
import {
  METRICA_PROFISSIONAIS_CADASTRADOS,
  METRICA_PROFISSIONAIS_POR_ESPECIALIDADE,
  registrarMedidoresProfissionais,
} from '../../../../src/infrastructure/metricas/metricas-profissionais.js';
import { criarMetricas } from '../../../../src/infrastructure/observabilidade/metricas.js';
import { valorMetrica } from '../observabilidade/apoio-metricas.js';
import { criarLoggerFalso } from '../mensageria/dubles-rabbitmq.js';

function montar(medidas: MedidasProfissionais) {
  const metricas = criarMetricas({ servico: 'cinebridge-profissionais' });
  const { logger, mensagens } = criarLoggerFalso();
  registrarMedidoresProfissionais(metricas, medidas, logger);
  return { metricas, mensagens };
}

describe('registrarMedidoresProfissionais', () => {
  it('lê o total e a contagem por especialidade do banco a cada coleta', async () => {
    const medidas = {
      contar: vi.fn(() => Promise.resolve(10)),
      contarPorEspecialidade: vi.fn(() =>
        Promise.resolve([
          { especialidade: 'DIRETOR', total: 6 },
          { especialidade: 'EDITOR', total: 4 },
        ]),
      ),
    };
    const { metricas } = montar(medidas);

    const texto = await metricas.registro.metrics();

    expect(texto).toContain(`# TYPE ${METRICA_PROFISSIONAIS_CADASTRADOS} gauge`);
    expect(await valorMetrica(metricas, METRICA_PROFISSIONAIS_CADASTRADOS, {})).toBe(10);
    expect(
      await valorMetrica(metricas, METRICA_PROFISSIONAIS_POR_ESPECIALIDADE, {
        especialidade: 'DIRETOR',
      }),
    ).toBe(6);
    expect(
      await valorMetrica(metricas, METRICA_PROFISSIONAIS_POR_ESPECIALIDADE, {
        especialidade: 'EDITOR',
      }),
    ).toBe(4);
    expect(texto).toContain('servico="cinebridge-profissionais"');
  });

  it('remove da série uma especialidade que deixou de existir', async () => {
    const lotes = [
      [
        { especialidade: 'DIRETOR', total: 2 },
        { especialidade: 'EDITOR', total: 1 },
      ],
      [{ especialidade: 'DIRETOR', total: 2 }],
    ];
    const medidas = {
      contar: vi.fn(() => Promise.resolve(3)),
      contarPorEspecialidade: vi.fn(() => Promise.resolve(lotes.shift() ?? [])),
    };
    const { metricas } = montar(medidas);

    await metricas.registro.metrics();
    const segunda = await metricas.registro.metrics();

    expect(segunda).toContain('especialidade="DIRETOR"');
    expect(segunda).not.toContain('especialidade="EDITOR"');
  });

  it('mantém o último valor e registra aviso quando o banco falha', async () => {
    let falhar = false;
    const medidas = {
      contar: vi.fn(() => (falhar ? Promise.reject(new Error('banco fora')) : Promise.resolve(10))),
      contarPorEspecialidade: vi.fn(() =>
        falhar
          ? Promise.reject(new Error('banco fora'))
          : Promise.resolve([{ especialidade: 'DIRETOR', total: 10 }]),
      ),
    };
    const { metricas, mensagens } = montar(medidas);
    await metricas.registro.metrics();

    falhar = true;
    const texto = await metricas.registro.metrics();

    expect(texto).toContain(
      `${METRICA_PROFISSIONAIS_CADASTRADOS}{servico="cinebridge-profissionais"} 10`,
    );
    expect(texto).toContain('especialidade="DIRETOR"');
    expect(mensagens('warn')).toHaveLength(2);
  });
});
