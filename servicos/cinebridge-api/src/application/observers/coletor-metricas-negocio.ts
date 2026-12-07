import type { EventoRecomendacao, TipoEvento } from '../../domain/eventos/evento-recomendacao.js';
import type { Observador } from '../ports/observador.js';
import type { EventoConvite, RegistroMetricasNegocio } from '../ports/registro-metricas-negocio.js';

const CONVITE_POR_TIPO: Readonly<Partial<Record<TipoEvento, EventoConvite>>> = {
  CONVITE_ENVIADO: 'enviado',
  CONVITE_ACEITO: 'aceito',
  CONVITE_RECUSADO: 'recusado',
  CONVITE_EXPIRADO: 'expirado',
};

export class ColetorMetricasNegocio implements Observador {
  readonly nome = 'coletor-metricas-negocio';
  readonly interesses: readonly TipoEvento[] = [
    'RECOMENDACAO_GERADA',
    'CONVITE_ENVIADO',
    'CONVITE_ACEITO',
    'CONVITE_RECUSADO',
    'CONVITE_EXPIRADO',
  ];

  constructor(private readonly registro: RegistroMetricasNegocio) {}

  async atualizar(evento: EventoRecomendacao): Promise<void> {
    if (evento.tipo === 'RECOMENDACAO_GERADA') {
      this.registro.recomendacaoGerada(evento.dados.estrategia);
      return;
    }
    const convite = CONVITE_POR_TIPO[evento.tipo];
    if (convite !== undefined) {
      this.registro.convite(convite);
    }
  }
}
