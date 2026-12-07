export const METRICA_DURACAO_RECOMENDACAO = 'cinebridge_recomendacao_duracao_segundos';
export const METRICA_CONSULTAS_CACHE = 'cinebridge_cache_recomendacoes_consultas_total';
export const METRICA_CPU_CONTAINER = 'cinebridge_container_cpu_percentual';
export const METRICA_VOLUME = 'cinebridge_volume_dados_bytes';
export const METRICA_REVISAO_API = 'cinebridge_configuracao_revisao';
export const METRICA_TTL_API = 'cinebridge_configuracao_cache_ttl_segundos';
export const METRICA_MAXIMO_API = 'cinebridge_configuracao_cache_maximo';
export const METRICA_AMOSTRAGEM_API = 'cinebridge_configuracao_amostragem_rastreamento';
export const JANELA_TAXA_LATENCIA = '1m';

export function textoPromql(valor: string): string {
  return `"${valor.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function escaparRegex(valor: string): string {
  return valor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function subconsulta(funcao: string, expressao: string, janela: string, passo: string): string {
  return `${funcao}((${expressao})[${janela}:${passo}])`;
}

export function latenciaRecomendador(filtroEstrategia: string): string {
  const seletor = `{estrategia=~${textoPromql(filtroEstrategia)}}`;
  return (
    `sum(rate(${METRICA_DURACAO_RECOMENDACAO}_sum${seletor}[${JANELA_TAXA_LATENCIA}]))` +
    ` / sum(rate(${METRICA_DURACAO_RECOMENDACAO}_count${seletor}[${JANELA_TAXA_LATENCIA}]))`
  );
}

export interface ParametrosConsultaLatencia {
  readonly filtroEstrategia: string;
  readonly janela: string;
  readonly passo: string;
}

export function minimoLatencia(p: ParametrosConsultaLatencia): string {
  return subconsulta('min_over_time', latenciaRecomendador(p.filtroEstrategia), p.janela, p.passo);
}

export function amostrasLatencia(p: ParametrosConsultaLatencia): string {
  return subconsulta(
    'count_over_time',
    latenciaRecomendador(p.filtroEstrategia),
    p.janela,
    p.passo,
  );
}

export function acertosCache(janela: string): string {
  return `sum(increase(${METRICA_CONSULTAS_CACHE}{resultado="acerto"}[${janela}]))`;
}

export function consultasCache(janela: string): string {
  return `sum(increase(${METRICA_CONSULTAS_CACHE}[${janela}]))`;
}

export function cpuServicos(servicos: readonly string[]): string {
  const regex = servicos.map(escaparRegex).join('|');
  return `avg by (servico) (${METRICA_CPU_CONTAINER}{servico=~${textoPromql(regex)}})`;
}

export function minimoCpu(servicos: readonly string[], janela: string, passo: string): string {
  return subconsulta('min_over_time', cpuServicos(servicos), janela, passo);
}

export function maximoCpu(servicos: readonly string[], janela: string, passo: string): string {
  return subconsulta('max_over_time', cpuServicos(servicos), janela, passo);
}

export function amostrasCpu(servicos: readonly string[], janela: string, passo: string): string {
  return subconsulta('count_over_time', cpuServicos(servicos), janela, passo);
}

export function crescimentoVolume(volume: string, janela: string): string {
  return `delta(${METRICA_VOLUME}{volume=${textoPromql(volume)}}[${janela}])`;
}

export const REVISAO_MINIMA_API = `min(${METRICA_REVISAO_API})`;
export const TTL_CACHE_API = `max(${METRICA_TTL_API})`;
export const MAXIMO_CACHE_API = `max(${METRICA_MAXIMO_API})`;
export const AMOSTRAGEM_API = `min(${METRICA_AMOSTRAGEM_API})`;
