import Value from 'typebox/value';
import { describe, expect, it } from 'vitest';
import {
  ESTRATEGIA_DO_TIPO,
  EXCHANGE_GOVERNANCA,
  EsquemaConfiguracaoAlterada,
  EsquemaConfiguracaoDinamica,
  TIPO_CONFIGURACAO_ALTERADA,
  chaveConfiguracao,
  filaGovernanca,
} from '../../../src/contratos/configuracao-dinamica.js';
import { criarEnvelope } from '../../../src/contratos/mensageria.js';

const DADOS = {
  revisao: 3,
  estrategiaPrincipal: 'regras-orcamento',
  cache: { ttlMs: 120_000, maximo: 500 },
  rastreamento: { amostragem: 1 },
  regra: 'latencia-recomendador',
  motivo: 'Latência média do recomendador principal acima de 2 s',
};

describe('contrato da configuração dinâmica', () => {
  it('fixa exchange, chave, fila e tipo', () => {
    expect(EXCHANGE_GOVERNANCA).toBe('cinebridge.governanca');
    expect(TIPO_CONFIGURACAO_ALTERADA).toBe('CONFIGURACAO_ALTERADA');
    expect(ESTRATEGIA_DO_TIPO).toBe('recomendador-do-tipo');
    expect(chaveConfiguracao('cinebridge-api')).toBe('configuracao.cinebridge-api');
    expect(filaGovernanca('cinebridge-api', 'host', 42)).toBe('governanca.cinebridge-api.host.42');
  });

  it('aceita o retrato completo e estratégia nula', () => {
    expect(Value.Check(EsquemaConfiguracaoDinamica, DADOS)).toBe(true);
    expect(Value.Check(EsquemaConfiguracaoDinamica, { ...DADOS, estrategiaPrincipal: null })).toBe(
      true,
    );
  });

  it.each([
    { revisao: 0 },
    { cache: { ttlMs: 999, maximo: 500 } },
    { cache: { ttlMs: 1_000, maximo: 100_001 } },
    { rastreamento: { amostragem: 1.5 } },
    { motivo: '' },
  ])('recusa %j', (alteracao) => {
    expect(Value.Check(EsquemaConfiguracaoDinamica, { ...DADOS, ...alteracao })).toBe(false);
  });

  it('valida o envelope publicado pela governança', () => {
    const envelope = criarEnvelope(TIPO_CONFIGURACAO_ALTERADA, DADOS, 'cinebridge-governanca');
    expect(Value.Check(EsquemaConfiguracaoAlterada, envelope)).toBe(true);
    expect(Value.Check(EsquemaConfiguracaoAlterada, { ...envelope, tipo: 'OUTRO' })).toBe(false);
  });
});
