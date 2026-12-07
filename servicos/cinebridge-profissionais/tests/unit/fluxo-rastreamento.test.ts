import { SpanKind, context, propagation, trace } from '@opentelemetry/api';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CadastroProfissionais } from '../../src/application/ports/cadastro-profissionais.js';
import { RespondedorConsultaProfissionais } from '../../src/application/respondedor-consulta-profissionais.js';
import { criarEnvelope } from '../../src/contratos/mensageria.js';
import { ConexaoRabbitMQ } from '../../src/infrastructure/mensageria/conexao-rabbitmq.js';
import { ConsumidorFila } from '../../src/infrastructure/mensageria/consumidor-fila.js';
import { PublicadorConfirmado } from '../../src/infrastructure/mensageria/publicador-confirmado.js';
import { criarInstrumentacaoMensageria } from '../../src/infrastructure/observabilidade/instrumentacao-mensageria.js';
import { criarMetricas } from '../../src/infrastructure/observabilidade/metricas.js';
import { executarComSpan } from '../../src/infrastructure/observabilidade/rastreamento.js';
import { criarLinhaCompleta } from './helpers-cadastro.js';
import {
  CONFIG_RABBITMQ,
  criarConectorFalso,
  criarLoggerFalso,
  liberarTarefas,
} from './infrastructure/mensageria/dubles-rabbitmq.js';
import {
  iniciarRastreamentoEmMemoria,
  type RastreamentoEmMemoria,
} from './infrastructure/observabilidade/apoio-rastreamento.js';

const FILA = 'consulta-profissionais';

describe('rastreamento da consulta RPC de profissionais', () => {
  let ativo: RastreamentoEmMemoria;

  beforeEach(() => {
    ativo = iniciarRastreamentoEmMemoria();
  });

  afterEach(async () => {
    await ativo.rastreamento.encerrar();
  });

  it('responde dentro do trace da consulta e injeta o traceparent na resposta', async () => {
    const conector = criarConectorFalso();
    const { logger } = criarLoggerFalso();
    const conexao = new ConexaoRabbitMQ(CONFIG_RABBITMQ, logger, {
      intervaloReconexaoMs: 1_000,
      conectar: conector.conectar,
    });
    const metricas = criarMetricas({ servico: 'cinebridge-profissionais' });
    const instrumentacao = criarInstrumentacaoMensageria(metricas);
    const publicador = new PublicadorConfirmado(conexao, logger, { instrumentacao });
    const cadastro: CadastroProfissionais = {
      listarAtivos: () => Promise.resolve([criarLinhaCompleta('p1')]),
      obterPorIds: () => Promise.resolve([]),
      obterPorId: () => Promise.resolve(undefined),
      listarResumo: () => Promise.resolve([]),
    };
    const respondedor = new RespondedorConsultaProfissionais(cadastro, publicador, logger);
    const consumidor = new ConsumidorFila<unknown>(
      conexao,
      {
        fila: FILA,
        prefetch: 4,
        validar: (valor): valor is unknown => typeof valor === 'object' && valor !== null,
        atrasoNovaTentativaMs: 0,
        instrumentacao,
      },
      logger,
    );
    consumidor.adicionarObservador(respondedor);
    await conexao.iniciar();
    await consumidor.iniciar();

    const headersConsulta: Record<string, unknown> = {};
    const traceRequisicao = await executarComSpan('consultar api', {}, async (span) => {
      propagation.inject(trace.setSpan(context.active(), span), headersConsulta);
      return span.spanContext().traceId;
    });
    const canal = conector.ultimoModelo.ultimoCanal;
    canal.entregar(
      FILA,
      criarEnvelope('CONSULTA_PROFISSIONAIS', { operacao: 'listar-ativos' }, 'cinebridge-api'),
      {
        headers: headersConsulta,
        replyTo: 'consulta-profissionais.resposta.x',
        correlationId: 'c1',
      },
    );
    await liberarTarefas(30);

    const spans = ativo.exportador.getFinishedSpans();
    const consumo = spans.find((span) => span.kind === SpanKind.CONSUMER);
    const publicacao = spans.find((span) => span.kind === SpanKind.PRODUCER);
    expect(consumo?.name).toBe(`processar ${FILA}`);
    expect(consumo?.spanContext().traceId).toBe(traceRequisicao);
    expect(publicacao?.name).toBe('publicar consulta-profissionais.resposta');
    expect(publicacao?.parentSpanContext?.spanId).toBe(consumo?.spanContext().spanId);
    expect(canal.publicacoes).toHaveLength(1);
    const traceparent = (canal.publicacoes[0]?.propriedades.headers as Record<string, unknown>)
      .traceparent;
    expect(traceparent).toContain(traceRequisicao);
    await conexao.encerrar();
  });
});
