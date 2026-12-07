import type { CanalNotificacao } from '../../domain/aviso.js';

export const RESULTADOS_ENTREGA = ['entregue', 'repetida', 'falha'] as const;
export type ResultadoEntrega = (typeof RESULTADOS_ENTREGA)[number];

export interface RegistroEntregas {
  registrar(canal: CanalNotificacao, resultado: ResultadoEntrega, quantidade: number): void;
}

export const SEM_REGISTRO_ENTREGAS: RegistroEntregas = {
  registrar: () => undefined,
};
