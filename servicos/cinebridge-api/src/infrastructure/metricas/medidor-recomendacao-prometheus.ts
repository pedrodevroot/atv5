import { SpanKind } from '@opentelemetry/api';
import { Histogram } from 'prom-client';
import type {
  AtributosMedicao,
  MedidorRecomendacao,
} from '../../application/ports/medidor-recomendacao.js';
import type { Metricas } from '../observabilidade/metricas.js';
import { rastreador, registrarFalha } from '../observabilidade/rastreamento.js';

export const METRICA_RECOMENDACAO_DURACAO = 'cinebridge_recomendacao_duracao_segundos';
export const BUCKETS_RECOMENDACAO_SEGUNDOS: readonly number[] = [
  0.005, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 3, 5, 10,
];

export class MedidorRecomendacaoPrometheus implements MedidorRecomendacao {
  private readonly duracao: Histogram<'estrategia'>;

  constructor(
    metricas: Metricas,
    private readonly relogio: () => number = () => performance.now(),
  ) {
    this.duracao = new Histogram({
      name: METRICA_RECOMENDACAO_DURACAO,
      help: 'Tempo de execução de cada estratégia de recomendação em segundos',
      labelNames: ['estrategia'],
      buckets: [...BUCKETS_RECOMENDACAO_SEGUNDOS],
      registers: [metricas.registro],
    });
  }

  medir<T>(estrategia: string, acao: () => T, atributos: AtributosMedicao = {}): T {
    return rastreador().startActiveSpan(
      `recomendar ${estrategia}`,
      {
        kind: SpanKind.INTERNAL,
        attributes: {
          estrategia,
          ...(atributos.candidatos === undefined ? {} : { candidatos: atributos.candidatos }),
        },
      },
      (span) => {
        const inicio = this.relogio();
        try {
          return acao();
        } catch (erro) {
          registrarFalha(span, erro);
          throw erro;
        } finally {
          this.duracao.observe({ estrategia }, (this.relogio() - inicio) / 1000);
          span.end();
        }
      },
    );
  }
}
