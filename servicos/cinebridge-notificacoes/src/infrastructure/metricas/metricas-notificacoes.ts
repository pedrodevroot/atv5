import { Counter } from 'prom-client';
import {
  RESULTADOS_ENTREGA,
  type RegistroEntregas,
} from '../../application/ports/registro-entregas.js';
import { CANAIS_NOTIFICACAO } from '../../domain/aviso.js';
import type { Metricas } from '../observabilidade/metricas.js';

export const METRICA_NOTIFICACOES_ENTREGAS = 'cinebridge_notificacoes_entregas_total';

export function criarRegistroEntregas(metricas: Metricas): RegistroEntregas {
  const entregas = new Counter({
    name: METRICA_NOTIFICACOES_ENTREGAS,
    help: 'Notificações por canal e resultado da entrega (entregue, repetida ou falha)',
    labelNames: ['canal', 'resultado'],
    registers: [metricas.registro],
  });
  for (const canal of CANAIS_NOTIFICACAO) {
    for (const resultado of RESULTADOS_ENTREGA) {
      entregas.inc({ canal, resultado }, 0);
    }
  }
  return {
    registrar(canal, resultado, quantidade) {
      if (quantidade > 0) {
        entregas.inc({ canal, resultado }, quantidade);
      }
    },
  };
}
