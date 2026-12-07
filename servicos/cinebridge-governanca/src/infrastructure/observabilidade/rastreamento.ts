import {
  SpanKind,
  SpanStatusCode,
  context,
  propagation,
  trace,
  type Attributes,
  type Context,
  type Span,
} from '@opentelemetry/api';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  BatchSpanProcessor,
  ParentBasedSampler,
  TraceIdRatioBasedSampler,
  type Sampler,
  type SamplingResult,
  type SpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';

export const NOME_RASTREADOR = 'cinebridge';
export const CAMINHO_OTLP_TRACES = '/v1/traces';

export interface OpcoesRastreamento {
  readonly servico: string;
  readonly endpointOtlp: string;
  readonly amostragem: number;
  readonly ativo: boolean;
  readonly processadores?: readonly SpanProcessor[];
}

export interface Rastreamento {
  readonly amostrador: AmostradorAjustavel;
  encerrar(): Promise<void>;
}

export interface OpcoesSpan {
  readonly tipo?: SpanKind;
  readonly raiz?: boolean;
}

export function limitarRazao(razao: number): number {
  if (!Number.isFinite(razao)) {
    return 1;
  }
  return Math.min(Math.max(razao, 0), 1);
}

export class AmostradorAjustavel implements Sampler {
  private razaoAtual = 1;
  private delegado: TraceIdRatioBasedSampler = new TraceIdRatioBasedSampler(1);

  constructor(razao: number) {
    this.definirRazao(razao);
  }

  get razao(): number {
    return this.razaoAtual;
  }

  definirRazao(razao: number): void {
    this.razaoAtual = limitarRazao(razao);
    this.delegado = new TraceIdRatioBasedSampler(this.razaoAtual);
  }

  shouldSample(contexto: Context, traceId: string): SamplingResult {
    return this.delegado.shouldSample(contexto, traceId);
  }

  toString(): string {
    return `AmostradorAjustavel{${this.razaoAtual}}`;
  }
}

export function rastreador() {
  return trace.getTracer(NOME_RASTREADOR);
}

export function iniciarRastreamento(opcoes: OpcoesRastreamento): Rastreamento {
  const amostrador = new AmostradorAjustavel(opcoes.amostragem);
  if (!opcoes.ativo) {
    return { amostrador, encerrar: () => Promise.resolve() };
  }
  const processadores = opcoes.processadores ?? [
    new BatchSpanProcessor(
      new OTLPTraceExporter({ url: `${opcoes.endpointOtlp}${CAMINHO_OTLP_TRACES}` }),
    ),
  ];
  const provedor = new NodeTracerProvider({
    resource: resourceFromAttributes({ [ATTR_SERVICE_NAME]: opcoes.servico }),
    sampler: new ParentBasedSampler({ root: amostrador }),
    spanProcessors: [...processadores],
  });
  provedor.register();

  let encerramento: Promise<void> | undefined;
  return {
    amostrador,
    encerrar: () => {
      encerramento ??= (async () => {
        try {
          await provedor.forceFlush();
          await provedor.shutdown();
        } finally {
          trace.disable();
          context.disable();
          propagation.disable();
        }
      })();
      return encerramento;
    },
  };
}

export function registrarFalha(span: Span, erro: unknown): void {
  if (erro instanceof Error) {
    span.recordException(erro);
    span.setStatus({ code: SpanStatusCode.ERROR, message: erro.message });
    return;
  }
  span.setStatus({ code: SpanStatusCode.ERROR, message: String(erro) });
}

export async function executarComSpan<T>(
  nome: string,
  atributos: Attributes,
  fn: (span: Span) => Promise<T>,
  opcoes: OpcoesSpan = {},
): Promise<T> {
  return rastreador().startActiveSpan(
    nome,
    {
      kind: opcoes.tipo ?? SpanKind.INTERNAL,
      attributes: atributos,
      ...(opcoes.raiz === true ? { root: true } : {}),
    },
    async (span) => {
      try {
        return await fn(span);
      } catch (erro) {
        registrarFalha(span, erro);
        throw erro;
      } finally {
        span.end();
      }
    },
  );
}
