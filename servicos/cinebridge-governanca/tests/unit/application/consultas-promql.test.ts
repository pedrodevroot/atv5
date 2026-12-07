import { describe, expect, it } from 'vitest';
import {
  AMOSTRAGEM_API,
  MAXIMO_CACHE_API,
  REVISAO_MINIMA_API,
  TTL_CACHE_API,
  acertosCache,
  amostrasCpu,
  amostrasLatencia,
  consultasCache,
  cpuServicos,
  crescimentoVolume,
  escaparRegex,
  latenciaRecomendador,
  maximoCpu,
  minimoCpu,
  minimoLatencia,
  textoPromql,
} from '../../../src/application/consultas-promql.js';

const L =
  'sum(rate(cinebridge_recomendacao_duracao_segundos_sum{estrategia=~"recomendador-.+"}[1m]))' +
  ' / sum(rate(cinebridge_recomendacao_duracao_segundos_count{estrategia=~"recomendador-.+"}[1m]))';
const SERVICOS = [
  'cinebridge-api',
  'cinebridge-profissionais',
  'cinebridge-projetos',
  'cinebridge-notificacoes',
];
const C =
  'avg by (servico) (cinebridge_container_cpu_percentual{servico=~"cinebridge-api|cinebridge-profissionais|cinebridge-projetos|cinebridge-notificacoes"})';

describe('consultas PromQL da governança', () => {
  it('escapa textos e expressões regulares', () => {
    expect(textoPromql('a"b\\c')).toBe('"a\\"b\\\\c"');
    expect(escaparRegex('a.b+c')).toBe('a\\.b\\+c');
  });

  it('monta a latência do recomendador principal (regra 1)', () => {
    const parametros = { filtroEstrategia: 'recomendador-.+', janela: '5m', passo: '15s' };
    expect(latenciaRecomendador('recomendador-.+')).toBe(L);
    expect(minimoLatencia(parametros)).toBe(`min_over_time((${L})[5m:15s])`);
    expect(amostrasLatencia(parametros)).toBe(`count_over_time((${L})[5m:15s])`);
  });

  it('monta a taxa de acerto do cache (regra 2)', () => {
    expect(acertosCache('5m')).toBe(
      'sum(increase(cinebridge_cache_recomendacoes_consultas_total{resultado="acerto"}[5m]))',
    );
    expect(consultasCache('5m')).toBe(
      'sum(increase(cinebridge_cache_recomendacoes_consultas_total[5m]))',
    );
  });

  it('monta a CPU média por serviço (regra 3)', () => {
    expect(cpuServicos(SERVICOS)).toBe(C);
    expect(minimoCpu(SERVICOS, '10m', '30s')).toBe(`min_over_time((${C})[10m:30s])`);
    expect(maximoCpu(SERVICOS, '10m', '30s')).toBe(`max_over_time((${C})[10m:30s])`);
    expect(amostrasCpu(SERVICOS, '10m', '30s')).toBe(`count_over_time((${C})[10m:30s])`);
  });

  it('monta o crescimento dos volumes (regra 4)', () => {
    expect(crescimentoVolume('cinebridge-loki-dados', '1h')).toBe(
      'delta(cinebridge_volume_dados_bytes{volume="cinebridge-loki-dados"}[1h])',
    );
  });

  it('lê a configuração informada pelo api', () => {
    expect(REVISAO_MINIMA_API).toBe('min(cinebridge_configuracao_revisao)');
    expect(TTL_CACHE_API).toBe('max(cinebridge_configuracao_cache_ttl_segundos)');
    expect(MAXIMO_CACHE_API).toBe('max(cinebridge_configuracao_cache_maximo)');
    expect(AMOSTRAGEM_API).toBe('min(cinebridge_configuracao_amostragem_rastreamento)');
  });
});
