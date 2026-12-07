import { describe, expect, it } from 'vitest';
import { ESTADO_INICIAL, registrarAcao } from '../../../../src/domain/estado-governanca.js';
import { decidirEscala, type MedicaoEscala } from '../../../../src/domain/regras/escala.js';

const AGORA = new Date('2026-12-06T12:00:00.000Z');
const SERVICO = 'cinebridge-projetos';
const PARAMETROS = {
  cpuAltaPercentual: 70,
  cpuAltaJanela: '10m',
  cpuBaixaPercentual: 30,
  cpuBaixaJanela: '10m',
  passo: '30s',
  replicasMaximas: 2,
  intervaloMinimoMs: 600_000,
};

function medicao(parcial: Partial<MedicaoEscala>): MedicaoEscala {
  return {
    minimoAlta: 50,
    amostrasAlta: 20,
    maximoBaixa: 50,
    amostrasBaixa: 20,
    replicas: 0,
    ...parcial,
  };
}

describe('regra escala-horizontal', () => {
  it('fica sem dados sem amostras de CPU do serviço', () => {
    expect(
      decidirEscala(
        SERVICO,
        medicao({
          minimoAlta: undefined,
          amostrasAlta: undefined,
          maximoBaixa: undefined,
          amostrasBaixa: 0,
        }),
        ESTADO_INICIAL,
        PARAMETROS,
        AGORA,
      ),
    ).toMatchObject({ resultado: 'sem_dados' });
  });

  it('cria uma réplica com CPU acima de 70% durante toda a janela', () => {
    const decisao = decidirEscala(
      SERVICO,
      medicao({ minimoAlta: 85, maximoBaixa: 95 }),
      ESTADO_INICIAL,
      PARAMETROS,
      AGORA,
    );
    expect(decisao).toMatchObject({
      tipo: 'agir',
      acao: 'criar-replica',
      medicao: { valor: 85, limite: 70, janela: '10m', amostras: 20, servico: SERVICO },
      antes: { servico: SERVICO, replicas: 0 },
      depois: { servico: SERVICO, replicas: 1 },
    });
    expect(decisao).not.toHaveProperty('alteracao');
  });

  it.each([
    ['mínimo igual a 70', medicao({ minimoAlta: 70 })],
    ['cobertura insuficiente', medicao({ minimoAlta: 90, amostrasAlta: 17 })],
  ])('não sobe com %s', (_caso, valores) => {
    expect(decidirEscala(SERVICO, valores, ESTADO_INICIAL, PARAMETROS, AGORA)).toMatchObject({
      resultado: 'nao_acionada',
    });
  });

  it('não passa do número máximo de réplicas', () => {
    expect(
      decidirEscala(
        SERVICO,
        medicao({ minimoAlta: 90, replicas: 2 }),
        ESTADO_INICIAL,
        PARAMETROS,
        AGORA,
      ),
    ).toMatchObject({ resultado: 'nao_acionada', relevante: true });
  });

  it('remove todas as réplicas com CPU abaixo de 30% durante a janela de baixa', () => {
    expect(
      decidirEscala(
        SERVICO,
        medicao({ minimoAlta: 5, maximoBaixa: 12, replicas: 2 }),
        ESTADO_INICIAL,
        PARAMETROS,
        AGORA,
      ),
    ).toMatchObject({
      acao: 'remover-replicas',
      medicao: { valor: 12, limite: 30, amostras: 20 },
      antes: { replicas: 2 },
      depois: { replicas: 0 },
    });
  });

  it('não remove sem réplicas nem com cobertura insuficiente', () => {
    expect(
      decidirEscala(SERVICO, medicao({ maximoBaixa: 10 }), ESTADO_INICIAL, PARAMETROS, AGORA),
    ).toMatchObject({ resultado: 'nao_acionada' });
    expect(
      decidirEscala(
        SERVICO,
        medicao({ maximoBaixa: 10, amostrasBaixa: 10, replicas: 1 }),
        ESTADO_INICIAL,
        PARAMETROS,
        AGORA,
      ),
    ).toMatchObject({ resultado: 'nao_acionada' });
  });

  it('respeita o intervalo mínimo por serviço', () => {
    const recente = registrarAcao(
      ESTADO_INICIAL,
      `escala-horizontal:${SERVICO}`,
      new Date(AGORA.getTime() - 60_000),
    );
    expect(
      decidirEscala(SERVICO, medicao({ minimoAlta: 90 }), recente, PARAMETROS, AGORA),
    ).toMatchObject({ resultado: 'nao_acionada' });
    expect(
      decidirEscala('cinebridge-api', medicao({ minimoAlta: 90 }), recente, PARAMETROS, AGORA),
    ).toMatchObject({ tipo: 'agir' });
  });

  it('desce mesmo sem amostras da janela de alta', () => {
    expect(
      decidirEscala(
        SERVICO,
        medicao({ minimoAlta: undefined, amostrasAlta: undefined, maximoBaixa: 3, replicas: 1 }),
        ESTADO_INICIAL,
        PARAMETROS,
        AGORA,
      ),
    ).toMatchObject({ acao: 'remover-replicas' });
  });
});
