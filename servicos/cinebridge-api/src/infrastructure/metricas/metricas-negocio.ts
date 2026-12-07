import { Counter } from 'prom-client';
import {
  EVENTOS_CONVITE,
  type EventoConvite,
  type RegistroMetricasNegocio,
} from '../../application/ports/registro-metricas-negocio.js';
import type { Metricas } from '../observabilidade/metricas.js';

export const METRICA_RECOMENDACOES_GERADAS = 'cinebridge_recomendacoes_geradas_total';
export const METRICA_CONVITES = 'cinebridge_convites_total';

export function criarRegistroMetricasNegocio(
  metricas: Metricas,
  estrategias: readonly string[] = [],
): RegistroMetricasNegocio {
  const recomendacoes = new Counter({
    name: METRICA_RECOMENDACOES_GERADAS,
    help: 'Recomendações geradas, por estratégia',
    labelNames: ['estrategia'],
    registers: [metricas.registro],
  });
  const convites = new Counter({
    name: METRICA_CONVITES,
    help: 'Convites a profissionais, por evento (enviado, aceito, recusado ou expirado)',
    labelNames: ['evento'],
    registers: [metricas.registro],
  });
  for (const estrategia of estrategias) {
    recomendacoes.inc({ estrategia }, 0);
  }
  for (const evento of EVENTOS_CONVITE) {
    convites.inc({ evento }, 0);
  }
  return {
    recomendacaoGerada: (estrategia) => {
      recomendacoes.inc({ estrategia });
    },
    convite: (evento: EventoConvite) => {
      convites.inc({ evento });
    },
  };
}
