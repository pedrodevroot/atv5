import { SpanKind, SpanStatusCode, context, propagation, trace } from '@opentelemetry/api';
import type { Metricas } from './metricas.js';
import { rastreador, registrarFalha } from './rastreamento.js';

export const ATRIBUTO_SISTEMA_MENSAGERIA = 'messaging.system';
export const ATRIBUTO_DESTINO_MENSAGERIA = 'messaging.destination.name';
export const ATRIBUTO_OPERACAO_MENSAGERIA = 'messaging.operation.type';
export const ATRIBUTO_TIPO_MENSAGEM = 'cinebridge.mensagem.tipo';
export const ATRIBUTO_RESULTADO_MENSAGEM = 'cinebridge.mensagem.resultado';
export const SISTEMA_RABBITMQ = 'rabbitmq';
export const FILA_RESPOSTA_RPC = 'consulta-profissionais.resposta';

export type ResultadoPublicacao = 'confirmada' | 'falha';
export type ResultadoMensagemConsumida = 'ack' | 'nack' | 'descartada';

const RESULTADOS_CONSUMO: readonly string[] = ['ack', 'nack', 'descartada'];

export interface InstrumentacaoMensagens {
  aoPublicar<T>(
    destino: string,
    tipo: string,
    headers: Record<string, unknown>,
    publicar: () => Promise<T>,
  ): Promise<T>;
  aoConsumir<T>(
    fila: string,
    headers: Readonly<Record<string, unknown>> | undefined,
    processar: () => Promise<T>,
  ): Promise<T>;
}

export function normalizarDestino(nome: string): string {
  return nome.startsWith(`${FILA_RESPOSTA_RPC}.`) ? FILA_RESPOSTA_RPC : nome;
}

export function resultadoConsumo(valor: unknown): ResultadoMensagemConsumida {
  return typeof valor === 'string' && RESULTADOS_CONSUMO.includes(valor)
    ? (valor as ResultadoMensagemConsumida)
    : 'ack';
}

function lerCabecalho(
  headers: Readonly<Record<string, unknown>>,
  chave: string,
): string | undefined {
  const valor = headers[chave];
  if (typeof valor === 'string') {
    return valor;
  }
  return Buffer.isBuffer(valor) ? valor.toString('utf8') : undefined;
}

export function criarInstrumentacaoMensageria(metricas: Metricas): InstrumentacaoMensagens {
  return {
    async aoPublicar(destino, tipo, headers, publicar) {
      const nomeDestino = normalizarDestino(destino);
      const span = rastreador().startSpan(`publicar ${nomeDestino}`, {
        kind: SpanKind.PRODUCER,
        attributes: {
          [ATRIBUTO_SISTEMA_MENSAGERIA]: SISTEMA_RABBITMQ,
          [ATRIBUTO_DESTINO_MENSAGERIA]: destino,
          [ATRIBUTO_OPERACAO_MENSAGERIA]: 'send',
          [ATRIBUTO_TIPO_MENSAGEM]: tipo,
        },
      });
      const contextoSpan = trace.setSpan(context.active(), span);
      propagation.inject(contextoSpan, headers);
      try {
        const resultado = await context.with(contextoSpan, publicar);
        metricas.mensagensPublicadas.inc({ destino: nomeDestino, tipo, resultado: 'confirmada' });
        return resultado;
      } catch (erro) {
        metricas.mensagensPublicadas.inc({ destino: nomeDestino, tipo, resultado: 'falha' });
        registrarFalha(span, erro);
        throw erro;
      } finally {
        span.end();
      }
    },

    async aoConsumir(fila, headers, processar) {
      const nomeFila = normalizarDestino(fila);
      const pai = propagation.extract(context.active(), headers ?? {}, {
        keys: (portador) => Object.keys(portador),
        get: lerCabecalho,
      });
      const span = rastreador().startSpan(
        `processar ${nomeFila}`,
        {
          kind: SpanKind.CONSUMER,
          attributes: {
            [ATRIBUTO_SISTEMA_MENSAGERIA]: SISTEMA_RABBITMQ,
            [ATRIBUTO_DESTINO_MENSAGERIA]: fila,
            [ATRIBUTO_OPERACAO_MENSAGERIA]: 'process',
          },
        },
        pai,
      );
      const parar = metricas.mensagemProcessamento.startTimer({ fila: nomeFila });
      try {
        const retorno = await context.with(trace.setSpan(pai, span), processar);
        const resultado = resultadoConsumo(retorno);
        metricas.mensagensConsumidas.inc({ fila: nomeFila, resultado });
        span.setAttribute(ATRIBUTO_RESULTADO_MENSAGEM, resultado);
        if (resultado === 'nack') {
          span.setStatus({ code: SpanStatusCode.ERROR });
        }
        return retorno;
      } catch (erro) {
        metricas.mensagensConsumidas.inc({ fila: nomeFila, resultado: 'nack' });
        span.setAttribute(ATRIBUTO_RESULTADO_MENSAGEM, 'nack');
        registrarFalha(span, erro);
        throw erro;
      } finally {
        parar();
        span.end();
      }
    },
  };
}
