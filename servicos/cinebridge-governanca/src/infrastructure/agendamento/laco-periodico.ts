export interface LoggerLaco {
  error(dados: object, mensagem: string): void;
}

export interface Temporizador {
  agendar(funcao: () => void, atrasoMs: number): NodeJS.Timeout;
  cancelar(temporizador: NodeJS.Timeout | undefined): void;
}

export const TEMPORIZADOR_NODE: Temporizador = {
  agendar: (funcao, atrasoMs) => setTimeout(funcao, atrasoMs),
  cancelar: (temporizador) => {
    clearTimeout(temporizador);
  },
};

export class LacoPeriodico {
  private temporizadorAtual: NodeJS.Timeout | undefined;
  private execucao: Promise<void> | undefined;
  private ativo = false;

  constructor(
    readonly nome: string,
    private readonly intervaloMs: number,
    private readonly tarefa: () => Promise<void>,
    private readonly logger: LoggerLaco,
    private readonly temporizador: Temporizador = TEMPORIZADOR_NODE,
  ) {}

  get emExecucao(): boolean {
    return this.ativo;
  }

  iniciar(): void {
    if (this.ativo) {
      return;
    }
    this.ativo = true;
    this.agendar(0);
  }

  async parar(): Promise<void> {
    this.ativo = false;
    this.temporizador.cancelar(this.temporizadorAtual);
    this.temporizadorAtual = undefined;
    await this.execucao;
  }

  private agendar(atrasoMs: number): void {
    this.temporizadorAtual = this.temporizador.agendar(() => {
      this.temporizadorAtual = undefined;
      this.execucao = this.executar();
    }, atrasoMs);
  }

  private async executar(): Promise<void> {
    try {
      await this.tarefa();
    } catch (erro) {
      this.logger.error({ err: erro, laco: this.nome }, `Falha no laço ${this.nome}`);
    }
    if (this.ativo) {
      this.agendar(this.intervaloMs);
    }
  }
}
