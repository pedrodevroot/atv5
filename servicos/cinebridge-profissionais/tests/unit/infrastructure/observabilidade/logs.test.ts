import { INVALID_SPAN_CONTEXT, context, trace } from '@opentelemetry/api';
import { pino } from 'pino';
import { afterEach, describe, expect, it } from 'vitest';
import {
  carimboTempo,
  contextoCorrelacao,
  criarOpcoesLogger,
} from '../../../../src/infrastructure/observabilidade/logs.js';
import { executarComSpan } from '../../../../src/infrastructure/observabilidade/rastreamento.js';
import { iniciarRastreamentoEmMemoria, type RastreamentoEmMemoria } from './apoio-rastreamento.js';

const ISO_8601 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function criarLoggerMemoria() {
  const linhas: string[] = [];
  const logger = pino(
    criarOpcoesLogger({ servico: 'cinebridge-projetos', nivel: 'info', desenvolvimento: false }),
    {
      write(linha: string) {
        linhas.push(linha);
      },
    },
  );
  const registros = () => linhas.map((linha) => JSON.parse(linha) as Record<string, unknown>);
  return { logger, linhas, registros };
}

describe('criarOpcoesLogger', () => {
  let ativo: RastreamentoEmMemoria | undefined;

  afterEach(async () => {
    await ativo?.rastreamento.encerrar();
    ativo = undefined;
  });

  it('gera uma linha JSON com timestamp, nível, serviço, correlação, mensagem e metadados', async () => {
    ativo = iniciarRastreamentoEmMemoria();
    const { logger, linhas, registros } = criarLoggerMemoria();

    const span = await executarComSpan('operacao', {}, async (atual) => {
      logger.info({ fila: 'atualizacoes-projetos', projetoId: 'p1' }, 'Ciclo registrado');
      return atual.spanContext();
    });

    expect(linhas).toHaveLength(1);
    expect(linhas[0]?.endsWith('\n')).toBe(true);
    const [registro] = registros();
    expect(registro).toEqual({
      nivel: 'info',
      timestamp: expect.stringMatching(ISO_8601) as string,
      servico: 'cinebridge-projetos',
      correlacaoId: span.traceId,
      traceId: span.traceId,
      spanId: span.spanId,
      fila: 'atualizacoes-projetos',
      projetoId: 'p1',
      mensagem: 'Ciclo registrado',
    });
    expect(Object.keys(registro ?? {}).slice(0, 2)).toEqual(['nivel', 'timestamp']);
  });

  it('usa correlacaoId nulo fora de um span', () => {
    const { logger, registros } = criarLoggerMemoria();

    logger.warn('Subida concluída');

    expect(registros()[0]).toEqual({
      nivel: 'warn',
      timestamp: expect.stringMatching(ISO_8601) as string,
      servico: 'cinebridge-projetos',
      correlacaoId: null,
      mensagem: 'Subida concluída',
    });
  });

  it('não emite linhas abaixo do nível configurado', () => {
    const { logger, linhas } = criarLoggerMemoria();

    logger.debug('detalhe');

    expect(linhas).toEqual([]);
  });

  it('usa o pino-pretty só em desenvolvimento, com as mesmas chaves', () => {
    const producao = criarOpcoesLogger({
      servico: 'cinebridge-api',
      nivel: 'debug',
      desenvolvimento: false,
    });
    const desenvolvimento = criarOpcoesLogger({
      servico: 'cinebridge-api',
      nivel: 'debug',
      desenvolvimento: true,
    });

    expect(producao).not.toHaveProperty('transport');
    expect(producao).toMatchObject({
      level: 'debug',
      messageKey: 'mensagem',
      base: { servico: 'cinebridge-api' },
    });
    expect(desenvolvimento.transport).toEqual({
      target: 'pino-pretty',
      options: {
        messageKey: 'mensagem',
        levelKey: 'nivel',
        timestampKey: 'timestamp',
        translateTime: 'SYS:HH:MM:ss.l',
      },
    });
  });
});

describe('contextoCorrelacao', () => {
  it('ignora um span ativo com contexto inválido', async () => {
    const { rastreamento } = iniciarRastreamentoEmMemoria();
    const invalido = trace.wrapSpanContext(INVALID_SPAN_CONTEXT);

    const resultado = context.with(trace.setSpan(context.active(), invalido), contextoCorrelacao);
    await rastreamento.encerrar();

    expect(resultado).toEqual({ correlacaoId: null });
  });

  it('formata o timestamp como campo JSON em ISO 8601', () => {
    const fragmento = carimboTempo();

    const objeto = JSON.parse(`{"a":1${fragmento}}`) as { timestamp: string };
    expect(objeto.timestamp).toMatch(ISO_8601);
  });
});
