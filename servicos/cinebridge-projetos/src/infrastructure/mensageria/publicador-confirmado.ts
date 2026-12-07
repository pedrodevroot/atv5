import { randomUUID } from 'node:crypto';
import type { ConfirmChannel, Options } from 'amqplib';
import {
  DECLARACAO_FILA_DURAVEL,
  ErroMensageria,
  SEM_INSTRUMENTACAO,
  descreverErro,
  type ConexaoRabbitMQ,
  type InstrumentacaoMensageria,
  type LoggerMensageria,
} from './conexao-rabbitmq.js';

export interface PropriedadesPublicacao {
  readonly messageId: string;
  readonly type: string;
  readonly correlationId?: string;
  readonly expiration?: string;
  readonly replyTo?: string;
  readonly headers?: Readonly<Record<string, unknown>>;
}

export interface PropriedadesResposta {
  readonly messageId?: string;
  readonly type?: string;
}

export interface OpcoesPublicadorConfirmado {
  readonly limiteConexaoMs?: number;
  readonly limiteConfirmacaoMs?: number;
  readonly agora?: () => Date;
  readonly instrumentacao?: InstrumentacaoMensageria;
}

export const TIPO_CONTEUDO_JSON = 'application/json';
export const CODIFICACAO_CONTEUDO = 'utf-8';
export const TIPO_EXCHANGE_TOPICO = 'topic';
export const DECLARACAO_EXCHANGE_DURAVEL = {
  durable: true,
} as const satisfies Options.AssertExchange;
export const TIPO_RESPOSTA_PADRAO = 'resposta';

export function serializarCorpo(corpo: object): Buffer {
  return Buffer.from(JSON.stringify(corpo), 'utf8');
}

export function timestampAmqp(data: Date): number {
  return Math.floor(data.getTime() / 1000);
}

export async function aguardarConfirmacao(canal: ConfirmChannel, limiteMs: number): Promise<void> {
  let temporizador: NodeJS.Timeout | undefined;
  const limite = new Promise<never>((_resolver, rejeitar) => {
    temporizador = setTimeout(() => {
      rejeitar(
        new ErroMensageria(
          'PUBLICACAO_NAO_CONFIRMADA',
          `O RabbitMQ não confirmou a publicação em ${limiteMs} ms`,
        ),
      );
    }, limiteMs);
  });
  try {
    await Promise.race([canal.waitForConfirms(), limite]);
  } catch (erro) {
    if (erro instanceof ErroMensageria) {
      throw erro;
    }
    throw new ErroMensageria(
      'PUBLICACAO_NAO_CONFIRMADA',
      `O RabbitMQ não confirmou a publicação: ${descreverErro(erro)}`,
      { cause: erro },
    );
  } finally {
    clearTimeout(temporizador);
  }
}

export function enviarParaFila(
  canal: ConfirmChannel,
  fila: string,
  conteudo: Buffer,
  propriedades: Options.Publish,
): void {
  try {
    canal.sendToQueue(fila, conteudo, propriedades);
  } catch (erro) {
    throw new ErroMensageria(
      'RABBITMQ_INDISPONIVEL',
      `Não foi possível publicar na fila ${fila}: ${descreverErro(erro)}`,
      { cause: erro },
    );
  }
}

export function enviarParaExchange(
  canal: ConfirmChannel,
  exchange: string,
  chave: string,
  conteudo: Buffer,
  propriedades: Options.Publish,
): void {
  try {
    canal.publish(exchange, chave, conteudo, propriedades);
  } catch (erro) {
    throw new ErroMensageria(
      'RABBITMQ_INDISPONIVEL',
      `Não foi possível publicar na exchange ${exchange}: ${descreverErro(erro)}`,
      { cause: erro },
    );
  }
}

function cabecalhos(headers: Record<string, unknown>): { headers?: Record<string, unknown> } {
  return Object.keys(headers).length === 0 ? {} : { headers };
}

export class PublicadorConfirmado {
  private readonly declaracoes = new WeakMap<ConfirmChannel, Map<string, Promise<unknown>>>();
  private readonly limiteConexaoMs: number | undefined;
  private readonly limiteConfirmacaoMs: number;
  private readonly agora: () => Date;
  private readonly instrumentacao: InstrumentacaoMensageria;

  constructor(
    private readonly conexao: ConexaoRabbitMQ,
    private readonly logger: LoggerMensageria,
    opcoes: OpcoesPublicadorConfirmado = {},
  ) {
    this.limiteConexaoMs = opcoes.limiteConexaoMs;
    this.limiteConfirmacaoMs = opcoes.limiteConfirmacaoMs ?? 10_000;
    this.agora = opcoes.agora ?? (() => new Date());
    this.instrumentacao = opcoes.instrumentacao ?? SEM_INSTRUMENTACAO;
  }

  async publicar(fila: string, corpo: object, propriedades: PropriedadesPublicacao): Promise<void> {
    const contexto = {
      fila,
      messageId: propriedades.messageId,
      type: propriedades.type,
      correlationId: propriedades.correlationId,
    };
    const headers: Record<string, unknown> = { ...propriedades.headers };
    try {
      await this.instrumentacao.aoPublicar(fila, propriedades.type, headers, async () => {
        const canal = await this.conexao.canal(this.limiteConexaoMs);
        await this.declarar(canal, fila);
        enviarParaFila(canal, fila, serializarCorpo(corpo), {
          persistent: true,
          contentType: TIPO_CONTEUDO_JSON,
          contentEncoding: CODIFICACAO_CONTEUDO,
          timestamp: timestampAmqp(this.agora()),
          messageId: propriedades.messageId,
          type: propriedades.type,
          ...(propriedades.correlationId === undefined
            ? {}
            : { correlationId: propriedades.correlationId }),
          ...(propriedades.expiration === undefined ? {} : { expiration: propriedades.expiration }),
          ...(propriedades.replyTo === undefined ? {} : { replyTo: propriedades.replyTo }),
          ...cabecalhos(headers),
        });
        await aguardarConfirmacao(canal, this.limiteConfirmacaoMs);
      });
    } catch (erro) {
      this.logger.error({ ...contexto, err: erro }, `Falha ao publicar na fila ${fila}`);
      throw erro;
    }
    this.logger.info(contexto, `Mensagem publicada na fila ${fila}`);
  }

  async responder(
    replyTo: string,
    correlationId: string,
    corpo: object,
    propriedades: PropriedadesResposta = {},
  ): Promise<void> {
    const messageId = propriedades.messageId ?? randomUUID();
    const contexto = { replyTo, correlationId, messageId, type: propriedades.type };
    const headers: Record<string, unknown> = {};
    try {
      await this.instrumentacao.aoPublicar(
        replyTo,
        propriedades.type ?? TIPO_RESPOSTA_PADRAO,
        headers,
        async () => {
          const canal = await this.conexao.canal(this.limiteConexaoMs);
          enviarParaFila(canal, replyTo, serializarCorpo(corpo), {
            correlationId,
            messageId,
            contentType: TIPO_CONTEUDO_JSON,
            contentEncoding: CODIFICACAO_CONTEUDO,
            timestamp: timestampAmqp(this.agora()),
            ...(propriedades.type === undefined ? {} : { type: propriedades.type }),
            ...cabecalhos(headers),
          });
          await aguardarConfirmacao(canal, this.limiteConfirmacaoMs);
        },
      );
    } catch (erro) {
      this.logger.error({ ...contexto, err: erro }, 'Falha ao publicar a resposta');
      throw erro;
    }
    this.logger.info(contexto, `Resposta publicada na fila de retorno ${replyTo}`);
  }

  async publicarNaExchange(
    exchange: string,
    chave: string,
    corpo: object,
    propriedades: PropriedadesPublicacao,
  ): Promise<void> {
    const contexto = {
      exchange,
      chave,
      messageId: propriedades.messageId,
      type: propriedades.type,
      correlationId: propriedades.correlationId,
    };
    const headers: Record<string, unknown> = { ...propriedades.headers };
    try {
      await this.instrumentacao.aoPublicar(exchange, propriedades.type, headers, async () => {
        const canal = await this.conexao.canal(this.limiteConexaoMs);
        await this.declararExchange(canal, exchange);
        enviarParaExchange(canal, exchange, chave, serializarCorpo(corpo), {
          persistent: true,
          contentType: TIPO_CONTEUDO_JSON,
          contentEncoding: CODIFICACAO_CONTEUDO,
          timestamp: timestampAmqp(this.agora()),
          messageId: propriedades.messageId,
          type: propriedades.type,
          ...(propriedades.correlationId === undefined
            ? {}
            : { correlationId: propriedades.correlationId }),
          ...(propriedades.expiration === undefined ? {} : { expiration: propriedades.expiration }),
          ...cabecalhos(headers),
        });
        await aguardarConfirmacao(canal, this.limiteConfirmacaoMs);
      });
    } catch (erro) {
      this.logger.error({ ...contexto, err: erro }, `Falha ao publicar na exchange ${exchange}`);
      throw erro;
    }
    this.logger.info(contexto, `Mensagem publicada na exchange ${exchange} com a chave ${chave}`);
  }

  private declararExchange(canal: ConfirmChannel, exchange: string): Promise<unknown> {
    return this.declararUmaVez(canal, `exchange:${exchange}`, () =>
      canal.assertExchange(exchange, TIPO_EXCHANGE_TOPICO, DECLARACAO_EXCHANGE_DURAVEL),
    );
  }

  private declarar(canal: ConfirmChannel, fila: string): Promise<unknown> {
    return this.declararUmaVez(canal, `fila:${fila}`, () =>
      canal.assertQueue(fila, DECLARACAO_FILA_DURAVEL),
    );
  }

  private declararUmaVez(
    canal: ConfirmChannel,
    chave: string,
    declarar: () => Promise<unknown>,
  ): Promise<unknown> {
    let declaracoes = this.declaracoes.get(canal);
    if (!declaracoes) {
      declaracoes = new Map();
      this.declaracoes.set(canal, declaracoes);
    }
    const existente = declaracoes.get(chave);
    if (existente) {
      return existente;
    }
    const declaracao = declarar();
    declaracoes.set(chave, declaracao);
    const registro = declaracoes;
    void declaracao.catch(() => {
      registro.delete(chave);
    });
    return declaracao;
  }
}
