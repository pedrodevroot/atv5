import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErroAplicacao } from '../../../../../src/application/erros/erro-aplicacao.js';
import {
  EXCHANGE_GOVERNANCA,
  type ConfiguracaoDinamica,
} from '../../../../../src/contratos/configuracao-dinamica.js';
import { ConexaoRabbitMQ } from '../../../../../src/infrastructure/mensageria/rabbitmq/conexao-rabbitmq.js';
import {
  ConsumidorConfiguracaoDinamica,
  FILA_METRICA_CONFIGURACAO,
} from '../../../../../src/infrastructure/mensageria/rabbitmq/consumidor-configuracao-dinamica.js';
import {
  CONFIG_RABBITMQ,
  criarConectorFalso,
  criarInstrumentacaoFalsa,
  criarLoggerFalso,
  liberarTarefas,
} from './dubles-rabbitmq.js';

const FILA = 'governanca.cinebridge-api.host-teste.77';

function configuracao(revisao = 1): ConfiguracaoDinamica {
  return {
    revisao,
    estrategiaPrincipal: 'regras-orcamento',
    cache: { ttlMs: 5_000, maximo: 20 },
    rastreamento: { amostragem: 0.5 },
    regra: 'latencia-p95',
    motivo: 'p95 acima do limite',
  };
}

function envelope(dados: ConfiguracaoDinamica) {
  return {
    id: 'msg-1',
    tipo: 'CONFIGURACAO_ALTERADA',
    versao: 1,
    ocorridoEm: '2026-12-01T10:00:00.000Z',
    origem: 'cinebridge-governanca',
    dados,
  };
}

async function montar(opcoes: { conectar?: boolean } = {}) {
  const conector = criarConectorFalso();
  const { logger, mensagens } = criarLoggerFalso();
  const conexao = new ConexaoRabbitMQ(CONFIG_RABBITMQ, logger, { conectar: conector.conectar });
  const aplicador = { executar: vi.fn(() => 'aplicada' as const) };
  const instrumentacao = criarInstrumentacaoFalsa();
  const consumidor = new ConsumidorConfiguracaoDinamica(conexao, aplicador, logger, {
    hospedeiro: 'host-teste',
    pid: 77,
    instrumentacao,
  });
  if (opcoes.conectar ?? true) {
    await conexao.iniciar();
  }
  return {
    conector,
    conexao,
    consumidor,
    aplicador,
    logger,
    mensagens,
    instrumentacao,
    canal: () => conector.ultimoModelo.ultimoCanal,
  };
}

describe('ConsumidorConfiguracaoDinamica', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('declara a exchange, a fila exclusiva do processo e o binding, e consome sem auto-ack', async () => {
    const { consumidor, canal } = await montar();

    await consumidor.iniciar();

    expect(consumidor.fila).toBe(FILA);
    expect(consumidor.ativo).toBe(true);
    expect(canal().exchanges).toEqual([
      expect.objectContaining({ exchange: EXCHANGE_GOVERNANCA, tipo: 'topic' }),
    ]);
    expect(canal().declaracoes[0]?.fila).toBe(FILA);
    expect(canal().declaracoes[0]?.opcoes).toMatchObject({ durable: true, exclusive: true });
    expect(canal().vinculos).toEqual([
      { fila: FILA, exchange: EXCHANGE_GOVERNANCA, chave: 'configuracao.cinebridge-api' },
    ]);
    expect(canal().prefetches).toEqual([1]);
    expect(canal().assinaturaDa(FILA).opcoes).toMatchObject({ noAck: false });
  });

  it('aplica a configuração válida, confirma com ack e mede o consumo', async () => {
    const { consumidor, canal, aplicador, instrumentacao } = await montar();
    await consumidor.iniciar();

    const mensagem = canal().entregar(FILA, envelope(configuracao()));
    await liberarTarefas();

    expect(aplicador.executar).toHaveBeenCalledWith(configuracao());
    expect(canal().acks).toEqual([mensagem]);
    expect(canal().nacks).toEqual([]);
    expect(instrumentacao.consumos).toEqual([
      expect.objectContaining({ fila: FILA_METRICA_CONFIGURACAO, resultado: 'ack' }),
    ]);
  });

  it('descarta com nack sem recolocar na fila a mensagem fora do contrato ou não JSON', async () => {
    const { consumidor, canal, aplicador, instrumentacao, mensagens } = await montar();
    await consumidor.iniciar();

    canal().entregar(FILA, { tipo: 'CONFIGURACAO_ALTERADA', dados: { revisao: 'x' } });
    canal().entregar(FILA, Buffer.from('{quebrado'));
    await liberarTarefas();

    expect(aplicador.executar).not.toHaveBeenCalled();
    expect(canal().nacks).toHaveLength(2);
    expect(canal().nacks.every((nack) => !nack.requeue)).toBe(true);
    expect(instrumentacao.consumos.map((consumo) => consumo.resultado)).toEqual([
      'descartada',
      'descartada',
    ]);
    expect(mensagens('warn')).toContain('Mensagem de configuração dinâmica inválida descartada');
  });

  it('estratégia desconhecida: nack sem recolocar e aviso no log', async () => {
    const { consumidor, canal, aplicador, instrumentacao, mensagens } = await montar();
    aplicador.executar.mockImplementation(() => {
      throw new ErroAplicacao('ESTRATEGIA_DESCONHECIDA', 'x');
    });
    await consumidor.iniciar();

    canal().entregar(FILA, envelope(configuracao()));
    await liberarTarefas();

    expect(canal().nacks).toEqual([expect.objectContaining({ requeue: false })]);
    expect(instrumentacao.consumos[0]?.resultado).toBe('nack');
    expect(mensagens('warn')).toContain(
      'Configuração dinâmica recusada: estratégia inexistente; mensagem descartada',
    );
  });

  it('qualquer outra falha ao aplicar vira nack sem recolocar e erro no log', async () => {
    const { consumidor, canal, aplicador, mensagens } = await montar();
    aplicador.executar.mockImplementation(() => {
      throw new Error('boom');
    });
    await consumidor.iniciar();

    canal().entregar(FILA, envelope(configuracao()));
    await liberarTarefas();

    expect(canal().nacks).toEqual([expect.objectContaining({ requeue: false })]);
    expect(mensagens('error')).toContain(
      'Falha ao aplicar a configuração dinâmica; mensagem descartada',
    );
  });

  it('avisa quando não consegue confirmar a mensagem', async () => {
    const { consumidor, canal, mensagens } = await montar();
    await consumidor.iniciar();
    vi.spyOn(canal(), 'ack').mockImplementation(() => {
      throw new Error('canal fechado');
    });

    canal().entregar(FILA, envelope(configuracao()));
    await liberarTarefas();

    expect(mensagens('warn')).toContain(
      'Não foi possível confirmar a mensagem de configuração; o RabbitMQ vai reentregá-la',
    );
  });

  it('declara tudo de novo ao reconectar', async () => {
    const { consumidor, conector } = await montar();
    await consumidor.iniciar();

    conector.ultimoModelo.cair();
    await vi.advanceTimersByTimeAsync(5_000);
    await liberarTarefas(30);

    expect(conector.modelos).toHaveLength(2);

    const canal = conector.ultimoModelo.ultimoCanal;
    expect(canal.declaracoes[0]?.fila).toBe(FILA);
    expect(canal.exchanges).toHaveLength(1);
    expect(canal.filasConsumidas()).toEqual([FILA]);
    expect(consumidor.ativo).toBe(true);
  });

  it('só assina quando a conexão fica disponível', async () => {
    const { consumidor, conexao, conector } = await montar({ conectar: false });

    await consumidor.iniciar();
    expect(consumidor.ativo).toBe(false);
    await consumidor.iniciar();
    await conexao.iniciar();
    await liberarTarefas();

    expect(conector.ultimoModelo.ultimoCanal.filasConsumidas()).toEqual([FILA]);
  });

  it('parar cancela o consumo e é idempotente', async () => {
    const { consumidor, canal } = await montar();
    await consumidor.iniciar();

    await consumidor.parar();
    await consumidor.parar();

    expect(consumidor.ativo).toBe(false);
    expect(canal().cancelamentos).toHaveLength(1);
  });

  it('parar avisa e segue se o cancelamento falhar', async () => {
    const { consumidor, canal, mensagens } = await montar();
    await consumidor.iniciar();
    canal().falhaCancelamento = new Error('cancel falhou');

    await consumidor.parar();

    expect(mensagens('warn')).toContain(
      'Não foi possível cancelar o consumo de configuração dinâmica',
    );
  });

  it('falha de declaração na assinatura propaga o erro', async () => {
    const { consumidor, canal } = await montar();
    canal().falhaDeclaracao = new Error('declaração recusada');

    await expect(consumidor.iniciar()).rejects.toThrow('declaração recusada');
    expect(consumidor.ativo).toBe(false);
  });

  it('o encerramento da conexão para o consumidor', async () => {
    const { consumidor, conexao, canal } = await montar();
    await consumidor.iniciar();

    await conexao.encerrar();

    expect(consumidor.ativo).toBe(false);
    expect(canal().cancelamentos).toHaveLength(1);
  });
});
