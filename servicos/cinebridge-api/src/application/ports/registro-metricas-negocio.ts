export const EVENTOS_CONVITE = ['enviado', 'aceito', 'recusado', 'expirado'] as const;

export type EventoConvite = (typeof EVENTOS_CONVITE)[number];

export interface RegistroMetricasNegocio {
  recomendacaoGerada(estrategia: string): void;
  convite(evento: EventoConvite): void;
}
