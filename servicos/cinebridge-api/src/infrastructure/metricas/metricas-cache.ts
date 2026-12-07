import { Counter, Gauge } from 'prom-client';
import type {
  CacheRecomendacoes,
  ResultadoConsultaCache,
} from '../../application/strategies/decoradores/cache-decorator.js';
import type { Metricas } from '../observabilidade/metricas.js';

export const METRICA_CACHE_CONSULTAS = 'cinebridge_cache_recomendacoes_consultas_total';
export const METRICA_CACHE_ENTRADAS = 'cinebridge_cache_recomendacoes_entradas';
export const RESULTADOS_CONSULTA_CACHE: readonly ResultadoConsultaCache[] = ['acerto', 'falha'];

export function criarContadorConsultasCache(
  metricas: Metricas,
): (resultado: ResultadoConsultaCache) => void {
  const consultas = new Counter({
    name: METRICA_CACHE_CONSULTAS,
    help: 'Consultas ao cache de recomendações, por resultado (acerto ou falha)',
    labelNames: ['resultado'],
    registers: [metricas.registro],
  });
  for (const resultado of RESULTADOS_CONSULTA_CACHE) {
    consultas.inc({ resultado }, 0);
  }
  return (resultado) => {
    consultas.inc({ resultado });
  };
}

export function registrarMedidorEntradasCache(
  metricas: Metricas,
  cache: Pick<CacheRecomendacoes, 'tamanho'>,
): Gauge {
  return new Gauge({
    name: METRICA_CACHE_ENTRADAS,
    help: 'Entradas atualmente guardadas no cache de recomendações',
    aggregator: 'sum',
    registers: [metricas.registro],
    collect() {
      this.set(cache.tamanho);
    },
  });
}
