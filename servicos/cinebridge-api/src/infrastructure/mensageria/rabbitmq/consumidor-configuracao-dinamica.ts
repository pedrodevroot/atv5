import { hostname } from 'node:os';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { Compile } from 'typebox/compile';
import type { ResultadoConfiguracao } from '../../../application/use-cases/aplicar-configuracao-dinamica.js';
import { ErroAplicacao } from '../../../application/erros/erro-aplicacao.js';
import {
  EXCHANGE_GOVERNANCA,
  EsquemaConfiguracaoAlterada,
  chaveConfiguracao,
  filaGovernanca,
  type ConfiguracaoDinamica,
} from '../../../contratos/configuracao-dinamica.js';
import {
  DECLARACAO_FILA_RETORNO,
  SEM_INSTRUMENTACAO,
  type ConexaoRabbitMQ,
  type InstrumentacaoMensageria,
  type LoggerMensageria,
} from './conexao-rabbitmq.js';
import { DECLARACAO_EXCHANGE_DURAVEL, TIPO_EXCHANGE_TOPICO } from './publicador-confirmado.js';

export const SERVICO_CONFIGURADO = 'cinebridge-api';
export const FILA_METRICA_CONFIGURACAO = `governanca.${SERVICO_CONFIGURADO}`;

export interface AplicadorConfiguracao {
  executar(configuracao: ConfiguracaoDinamica): ResultadoConfiguracao;
}

export interface OpcoesConsumidorConfiguracao {
  readonly hospedeiro?: string;
  readonly pid?: number;
  readonly instrumentacao?: InstrumentacaoMensageria;
}

type ResultadoConsumo = 'ack' | 'nack' | 'descartada';

const validador = Compile(EsquemaConfiguracaoAlterada);

type Decodificacao =
  { readonly valido: true; readonly valor: unknown } | { readonly valido: false };

function decodificar(conteudo: Buffer): Decodificacao {
  try {
    return { valido: true, valor: JSON.parse(conteudo.toString('utf8')) as unknown };
  } catch {
    return { valido: false };
  }
}

export class ConsumidorConfiguracaoDinamica {
  readonly fila: string;
  private readonly instrumentacao: InstrumentacaoMensageria;
  private canalConsumo: ConfirmChannel | undefined;
  private etiqueta: string | undefined;
  private cancelarOuvinte: (() => void) | undefined;
  private cancelarTarefaEncerramento: (() => void) | undefined;
  private parando = false;

  constructor(
    private readonly conexao: ConexaoRabbitMQ,
    private readonly aplicador: AplicadorConfiguracao,
    private readonly logger: LoggerMensageria,
    opcoes: OpcoesConsumidorConfiguracao = {},
  ) {
    this.fila = filaGovernanca(
      SERVICO_CONFIGURADO,
      opcoes.hospedeiro ?? hostname(),
      opcoes.pid ?? process.pid,
    );
    this.instrumentacao = opcoes.instrumentacao ?? SEM_INSTRUMENTACAO;
  }

  get ativo(): boolean {
    return (
      !this.parando &&
      this.etiqueta !== undefined &&
      this.canalConsumo !== undefined &&
      this.canalConsumo === this.conexao.canalDisponivel
    );
  }

  async iniciar(): Promise<void> {
    if (this.cancelarOuvinte) {
      return;
    }
    this.parando = false;
    this.cancelarOuvinte = this.conexao.aoConectar((canal) => this.assinar(canal));
    this.cancelarTarefaEncerramento = this.conexao.antesDeEncerrar(() => this.parar());
    const canal = this.conexao.canalDisponivel;
    if (canal) {
      await this.assinar(canal);
    }
  }

  async parar(): Promise<void> {
    if (!this.cancelarOuvinte) {
      return;
    }
    this.parando = true;
    this.cancelarOuvinte();
    this.cancelarOuvinte = undefined;
    this.cancelarTarefaEncerramento?.();
    this.cancelarTarefaEncerramento = undefined;
    const canal = this.canalConsumo;
    const etiqueta = this.etiqueta;
    this.canalConsumo = undefined;
    this.etiqueta = undefined;
    if (canal && etiqueta) {
      try {
        await canal.cancel(etiqueta);
      } catch (erro) {
        this.logger.warn(
          { fila: this.fila, err: erro },
          'Não foi possível cancelar o consumo de configuração dinâmica',
        );
      }
    }
  }

  private async assinar(canal: ConfirmChannel): Promise<void> {
    if (this.parando || this.canalConsumo === canal) {
      return;
    }
    this.canalConsumo = canal;
    this.etiqueta = undefined;
    try {
      await canal.assertExchange(
        EXCHANGE_GOVERNANCA,
        TIPO_EXCHANGE_TOPICO,
        DECLARACAO_EXCHANGE_DURAVEL,
      );
      await canal.assertQueue(this.fila, DECLARACAO_FILA_RETORNO);
      await canal.bindQueue(this.fila, EXCHANGE_GOVERNANCA, chaveConfiguracao(SERVICO_CONFIGURADO));
      await canal.prefetch(1);
      const { consumerTag } = await canal.consume(
        this.fila,
        (mensagem) => {
          if (mensagem !== null) {
            void this.receber(canal, mensagem);
          }
        },
        { noAck: false },
      );
      if (this.interrompido(canal)) {
        await canal.cancel(consumerTag).catch(() => undefined);
        return;
      }
      this.etiqueta = consumerTag;
      this.logger.info(
        { fila: this.fila, exchange: EXCHANGE_GOVERNANCA },
        `Consumindo a configuração dinâmica na fila ${this.fila}`,
      );
    } catch (erro) {
      if (this.canalConsumo === canal) {
        this.canalConsumo = undefined;
      }
      throw erro;
    }
  }

  private interrompido(canal: ConfirmChannel): boolean {
    return this.parando || this.canalConsumo !== canal;
  }

  private async receber(canal: ConfirmChannel, mensagem: ConsumeMessage): Promise<void> {
    const bruto: unknown = mensagem.properties.headers;
    const headers =
      typeof bruto === 'object' && bruto !== null
        ? (bruto as Readonly<Record<string, unknown>>)
        : {};
    await this.instrumentacao.aoConsumir(FILA_METRICA_CONFIGURACAO, headers, () =>
      Promise.resolve(this.tratar(canal, mensagem)),
    );
  }

  private tratar(canal: ConfirmChannel, mensagem: ConsumeMessage): ResultadoConsumo {
    const contexto = { fila: this.fila, messageId: mensagem.properties.messageId as unknown };
    const decodificacao = decodificar(mensagem.content);
    if (!decodificacao.valido || !validador.Check(decodificacao.valor)) {
      this.logger.warn(
        { ...contexto, motivo: decodificacao.valido ? 'fora do contrato' : 'JSON inválido' },
        'Mensagem de configuração dinâmica inválida descartada',
      );
      this.confirmar(canal, mensagem, 'nack');
      return 'descartada';
    }
    const configuracao = decodificacao.valor.dados;
    try {
      this.aplicador.executar(configuracao);
    } catch (erro) {
      if (erro instanceof ErroAplicacao && erro.codigo === 'ESTRATEGIA_DESCONHECIDA') {
        this.logger.warn(
          { ...contexto, revisao: configuracao.revisao, err: erro },
          'Configuração dinâmica recusada: estratégia inexistente; mensagem descartada',
        );
      } else {
        this.logger.error(
          { ...contexto, revisao: configuracao.revisao, err: erro },
          'Falha ao aplicar a configuração dinâmica; mensagem descartada',
        );
      }
      this.confirmar(canal, mensagem, 'nack');
      return 'nack';
    }
    this.confirmar(canal, mensagem, 'ack');
    return 'ack';
  }

  private confirmar(
    canal: ConfirmChannel,
    mensagem: ConsumeMessage,
    confirmacao: 'ack' | 'nack',
  ): void {
    try {
      if (confirmacao === 'ack') {
        canal.ack(mensagem);
      } else {
        canal.nack(mensagem, false, false);
      }
    } catch (erro) {
      this.logger.warn(
        { fila: this.fila, err: erro },
        'Não foi possível confirmar a mensagem de configuração; o RabbitMQ vai reentregá-la',
      );
    }
  }
}
