import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import {
  iniciarRastreamento,
  type Rastreamento,
} from '../../../../src/infrastructure/observabilidade/rastreamento.js';

export const TRACE_ID_REMOTO = '4bf92f3577b34da6a3ce929d0e0e4736';
export const SPAN_ID_REMOTO = '00f067aa0ba902b7';
export const TRACEPARENT_AMOSTRADO = `00-${TRACE_ID_REMOTO}-${SPAN_ID_REMOTO}-01`;

export interface RastreamentoEmMemoria {
  readonly rastreamento: Rastreamento;
  readonly exportador: InMemorySpanExporter;
}

export function iniciarRastreamentoEmMemoria(amostragem = 1): RastreamentoEmMemoria {
  const exportador = new InMemorySpanExporter();
  const rastreamento = iniciarRastreamento({
    servico: 'cinebridge-teste',
    endpointOtlp: 'http://127.0.0.1:4318',
    amostragem,
    ativo: true,
    processadores: [new SimpleSpanProcessor(exportador)],
  });
  return { rastreamento, exportador };
}
