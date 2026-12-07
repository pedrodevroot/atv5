import { describe, expect, it, vi } from 'vitest';
import {
  LacoPeriodico,
  TEMPORIZADOR_NODE,
} from '../../../../src/infrastructure/agendamento/laco-periodico.js';

function montar(tarefa: () => Promise<void>) {
  const erros: string[] = [];
  const laco = new LacoPeriodico('teste', 1_000, tarefa, {
    error: (_dados, mensagem) => erros.push(mensagem),
  });
  return { laco, erros };
}

describe('LacoPeriodico', () => {
  it('executa já na partida e reagenda só depois que a execução termina', async () => {
    vi.useFakeTimers();
    try {
      let execucoes = 0;
      let liberar: () => void = () => undefined;
      const { laco } = montar(
        () =>
          new Promise<void>((resolver) => {
            execucoes += 1;
            liberar = resolver;
          }),
      );
      laco.iniciar();
      laco.iniciar();
      expect(laco.emExecucao).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(execucoes).toBe(1);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(execucoes).toBe(1);
      liberar();
      await vi.advanceTimersByTimeAsync(999);
      expect(execucoes).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(execucoes).toBe(2);
      liberar();
      const parada = laco.parar();
      await vi.advanceTimersByTimeAsync(5_000);
      await parada;
      expect(execucoes).toBe(2);
      expect(laco.emExecucao).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('registra a falha e continua', async () => {
    vi.useFakeTimers();
    try {
      let execucoes = 0;
      const { laco, erros } = montar(async () => {
        execucoes += 1;
        throw new Error('falhou');
      });
      laco.iniciar();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(execucoes).toBe(2);
      expect(erros).toEqual(['Falha no laço teste', 'Falha no laço teste']);
      await laco.parar();
    } finally {
      vi.useRealTimers();
    }
  });

  it('parar aguarda a execução em andamento', async () => {
    let terminou = false;
    const { laco } = montar(async () => {
      await new Promise((resolver) => setTimeout(resolver, 20));
      terminou = true;
    });
    laco.iniciar();
    await new Promise((resolver) => setTimeout(resolver, 5));
    await laco.parar();
    expect(terminou).toBe(true);
  });

  it('o temporizador padrão usa setTimeout', async () => {
    let chamado = false;
    const temporizador = TEMPORIZADOR_NODE.agendar(() => {
      chamado = true;
    }, 1);
    TEMPORIZADOR_NODE.cancelar(temporizador);
    await new Promise((resolver) => setTimeout(resolver, 10));
    expect(chamado).toBe(false);
  });
});
