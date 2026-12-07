import { SpanKind, context, propagation, trace } from '@opentelemetry/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RegistradorCicloVida } from '../../src/application/registrador-ciclo-vida.js';
import {
  ehAtualizacaoProjeto,
  type AtualizacaoProjeto,
} from '../../src/contratos/atualizacoes-projetos.js';
import { FILAS } from '../../src/contratos/mensageria.js';
import { RepositorioProjetos } from '../../src/infrastructure/banco/repositorio-projetos.js';
import { ConexaoRabbitMQ } from '../../src/infrastructure/mensageria/conexao-rabbitmq.js';
import { ConsumidorFila } from '../../src/infrastructure/mensageria/consumidor-fila.js';
import { PublicadorConfirmado } from '../../src/infrastructure/mensageria/publicador-confirmado.js';
import { criarInstrumentacaoMensageria } from '../../src/infrastructure/observabilidade/instrumentacao-mensageria.js';
import { criarMetricas } from '../../src/infrastructure/observabilidade/metricas.js';
import { executarComSpan } from '../../src/infrastructure/observabilidade/rastreamento.js';
import { DADOS_RECOMENDACAO, criarAtualizacao } from './fixtures.js';
import { BancoFalso } from './infrastructure/banco/banco-falso.js';
import {
  CONFIG_RABBITMQ,
  criarConectorFalso,
  criarLoggerFalso,
} from './infrastructure/mensageria/dubles-rabbitmq.js';
import {
  iniciarRastreamentoEmMemoria,
  type RastreamentoEmMemoria,
} from './infrastructure/observabilidade/apoio-rastreamento.js';

describe('rastreamento do consumo de atualizacoes-projetos', () => {
  let ativo: RastreamentoEmMemoria;

  beforeEach(() => {
    ativo = iniciarRastreamentoEmMemoria();
  });

  afterEach(async () => {
    await ativo.rastreamento.encerrar();
  });

  it('o evento publicado em eventos-projetos sai com o traceparent do mesmo trace', async () => {
    const conector = criarConectorFalso();
    const { logger } = criarLoggerFalso();
    const conexao = new ConexaoRabbitMQ(CONFIG_RABBITMQ, logger, {
      intervaloReconexaoMs: 10,
      limiteCanalMs: 50,
      conectar: conector.conectar,
    });
    const instrumentacao = criarInstrumentacaoMensageria(
      criarMetricas({ servico: 'cinebridge-projetos' }),
    );
    const repositorio = new RepositorioProjetos(new BancoFalso());
    const publicador = new PublicadorConfirmado(conexao, logger, {
      limiteConfirmacaoMs: 50,
      instrumentacao,
    });
    const consumidor = new ConsumidorFila<AtualizacaoProjeto>(
      conexao,
      {
        fila: FILAS.ATUALIZACOES_PROJETOS,
        prefetch: 1,
        validar: ehAtualizacaoProjeto,
        atrasoNovaTentativaMs: 0,
        instrumentacao,
      },
      logger,
    );
    consumidor.adicionarObservador(new RegistradorCicloVida(repositorio, publicador, logger));
    await conexao.iniciar();
    await consumidor.iniciar();

    const headers: Record<string, unknown> = {};
    const traceRequisicao = await executarComSpan('POST /projetos', {}, async (span) => {
      propagation.inject(trace.setSpan(context.active(), span), headers);
      return span.spanContext().traceId;
    });
    const atualizacao = criarAtualizacao('RECOMENDACAO_GERADA', DADOS_RECOMENDACAO);
    const canal = conector.ultimoModelo.ultimoCanal;
    canal.entregar(FILAS.ATUALIZACOES_PROJETOS, atualizacao, {
      messageId: atualizacao.id,
      headers,
    });
    await vi.waitFor(() => {
      expect(canal.acks).toHaveLength(1);
    });

    const spans = ativo.exportador.getFinishedSpans();
    const consumo = spans.find((span) => span.kind === SpanKind.CONSUMER);
    const publicacao = spans.find((span) => span.kind === SpanKind.PRODUCER);
    expect(consumo?.name).toBe(`processar ${FILAS.ATUALIZACOES_PROJETOS}`);
    expect(consumo?.spanContext().traceId).toBe(traceRequisicao);
    expect(publicacao?.name).toBe(`publicar ${FILAS.EVENTOS_PROJETOS}`);
    expect(publicacao?.parentSpanContext?.spanId).toBe(consumo?.spanContext().spanId);
    const publicada = canal.publicacoes.find((item) => item.fila === FILAS.EVENTOS_PROJETOS);
    expect((publicada?.propriedades.headers as Record<string, unknown>).traceparent).toContain(
      traceRequisicao,
    );
    await conexao.encerrar();
  });
});
