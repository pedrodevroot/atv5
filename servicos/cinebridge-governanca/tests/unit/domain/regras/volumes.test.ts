import { describe, expect, it } from 'vitest';
import { ESTADO_INICIAL, registrarAcao } from '../../../../src/domain/estado-governanca.js';
import {
  decidirCompactacaoTraces,
  decidirRotacaoLogs,
  periodoExclusaoLogs,
} from '../../../../src/domain/regras/volumes.js';

const AGORA = new Date('2026-12-06T12:00:00.000Z');
const MIB = 1_048_576;
const PARAMETROS = {
  janela: '1h',
  intervaloMinimoMs: 3_600_000,
  logsCrescimentoBytes: 256 * MIB,
  logsReter: '24h',
  logsSeletor: '{servico=~".+"}',
  tracesCrescimentoBytes: 256 * MIB,
  tracesAmostragemMinima: 0.1,
};

describe('regra volume-dados: rotação de logs', () => {
  it('calcula o período de exclusão entre 7 dias atrás e a retenção', () => {
    expect(periodoExclusaoLogs(AGORA, '24h')).toEqual({
      inicio: new Date('2026-11-29T12:00:00.000Z'),
      fim: new Date('2026-12-05T12:00:00.000Z'),
    });
  });

  it('fica sem dados sem série do volume', () => {
    expect(decidirRotacaoLogs(undefined, ESTADO_INICIAL, PARAMETROS, AGORA)).toMatchObject({
      resultado: 'sem_dados',
    });
  });

  it('não age com crescimento dentro do limite', () => {
    expect(decidirRotacaoLogs(256 * MIB, ESTADO_INICIAL, PARAMETROS, AGORA)).toMatchObject({
      resultado: 'nao_acionada',
    });
  });

  it('pede a exclusão dos logs antigos quando o volume cresce demais', () => {
    expect(decidirRotacaoLogs(300 * MIB, ESTADO_INICIAL, PARAMETROS, AGORA)).toMatchObject({
      tipo: 'agir',
      acao: 'rotacionar-logs',
      medicao: {
        valor: 300 * MIB,
        limite: 256 * MIB,
        janela: '1h',
        volume: 'cinebridge-loki-dados',
      },
      depois: {
        seletor: '{servico=~".+"}',
        inicio: '2026-11-29T12:00:00.000Z',
        fim: '2026-12-05T12:00:00.000Z',
      },
    });
  });

  it('respeita o intervalo mínimo da rotação', () => {
    const estado = registrarAcao(ESTADO_INICIAL, 'volume-dados:logs', AGORA);
    expect(decidirRotacaoLogs(300 * MIB, estado, PARAMETROS, AGORA)).toMatchObject({
      resultado: 'nao_acionada',
    });
  });
});

describe('regra volume-dados: compactação de traces', () => {
  it('fica sem dados sem série do volume', () => {
    expect(decidirCompactacaoTraces(Number.NaN, ESTADO_INICIAL, PARAMETROS, AGORA)).toMatchObject({
      resultado: 'sem_dados',
    });
  });

  it('não age com crescimento dentro do limite', () => {
    expect(decidirCompactacaoTraces(MIB, ESTADO_INICIAL, PARAMETROS, AGORA)).toMatchObject({
      resultado: 'nao_acionada',
    });
  });

  it('reduz a amostragem pela metade', () => {
    expect(decidirCompactacaoTraces(300 * MIB, ESTADO_INICIAL, PARAMETROS, AGORA)).toMatchObject({
      acao: 'reduzir-amostragem-traces',
      medicao: { volume: 'cinebridge-jaeger-dados' },
      antes: { rastreamento: { amostragem: 1 } },
      alteracao: { rastreamento: { amostragem: 0.5 } },
    });
  });

  it('para no piso', () => {
    const perto = { ...ESTADO_INICIAL, rastreamento: { amostragem: 0.15 } };
    expect(decidirCompactacaoTraces(300 * MIB, perto, PARAMETROS, AGORA)).toMatchObject({
      alteracao: { rastreamento: { amostragem: 0.1 } },
    });
    const piso = { ...ESTADO_INICIAL, rastreamento: { amostragem: 0.1 } };
    expect(decidirCompactacaoTraces(300 * MIB, piso, PARAMETROS, AGORA)).toMatchObject({
      resultado: 'nao_acionada',
      relevante: true,
    });
  });

  it('respeita o intervalo mínimo da compactação', () => {
    const estado = registrarAcao(ESTADO_INICIAL, 'volume-dados:traces', AGORA);
    expect(decidirCompactacaoTraces(300 * MIB, estado, PARAMETROS, AGORA)).toMatchObject({
      resultado: 'nao_acionada',
    });
  });
});
