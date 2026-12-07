import { trace } from '@opentelemetry/api';
import { afterEach, describe, expect, it } from 'vitest';
import type { Observador } from '../../../src/application/ports/observador.js';
import { carregarConfig } from '../../../src/config/config.js';
import { criarEvento } from '../../../src/domain/eventos/evento-recomendacao.js';
import { Papel } from '../../../src/domain/enums/papel.js';
import { criarMetricas } from '../../../src/infrastructure/observabilidade/metricas.js';
import { criarContainer } from '../../../src/container.js';
import { BarramentoEventosEmMemoria } from '../../../src/infrastructure/messaging/barramento-eventos-memoria.js';
import { EncaminhadorEventosProjeto } from '../../../src/application/observers/encaminhador-eventos-projeto.js';
import { criarInstrumentacaoMensageria } from '../../../src/infrastructure/observabilidade/instrumentacao-mensageria.js';
import { executarComSpan } from '../../../src/infrastructure/observabilidade/rastreamento.js';
import { RepositorioProjetosMemoria } from '../../../src/infrastructure/repositories/repositorio-projetos-memoria.js';
import { criarProjetoDemonstracao } from '../../fixtures/cadastro-demonstracao.js';
import { criarAmbienteOrquestracao } from '../../fixtures/orquestracao.js';
import {
  iniciarRastreamentoEmMemoria,
  type RastreamentoEmMemoria,
} from './observabilidade/apoio-rastreamento.js';
import { eventoEquipeFormada, eventoRecomendacao } from '../../fixtures/eventos.js';

describe('BarramentoEventosEmMemoria', () => {
  it('ignora inscrição repetida e remoção de observador desconhecido', async () => {
    const barramento = new BarramentoEventosEmMemoria();
    let chamadas = 0;
    const observador: Observador = {
      nome: 'contador',
      interesses: ['RECOMENDACAO_GERADA'],
      atualizar: () => {
        chamadas += 1;
        return Promise.resolve();
      },
    };

    barramento.adicionarObservador(observador);
    barramento.adicionarObservador(observador);
    barramento.removerObservador({ ...observador });
    barramento.notificarObservadores(eventoRecomendacao());
    await barramento.aguardarEntregas();

    expect(chamadas).toBe(1);
    expect(barramento.observadores).toEqual(['contador']);
  });

  it('isola até um tratador de falhas que também falha', async () => {
    const barramento = new BarramentoEventosEmMemoria(() => {
      throw new Error('logger quebrado');
    });
    barramento.adicionarObservador({
      nome: 'falho',
      interesses: '*',
      atualizar: () => {
        throw new Error('erro síncrono');
      },
    });

    barramento.notificarObservadores(eventoRecomendacao());

    await expect(barramento.aguardarEntregas()).resolves.toBeUndefined();
  });
});

describe('criarContainer', () => {
  const config = carregarConfig({ NODE_ENV: 'test', DB_USER: 'u', DB_PASSWORD: 's', DB_NAME: 'b' });

  it('liga ao barramento só os observadores de produção, sem os notificadores genéricos', () => {
    const container = criarContainer(config);

    expect(container.barramento.observadores).toEqual([
      'auditoria-recomendacao',
      'atualizador-composicao',
      'encaminhador-eventos-projeto',
      'publicador-integracao',
      'coletor-metricas-negocio',
    ]);
    expect(container.barramento.observadores).not.toContain('notificador-email');
    expect(container.barramento.observadores).not.toContain('notificador-interno');
  });

  it('publica só o tópico financeiro de equipe formada em produção', async () => {
    const container = criarContainer(config, undefined, { encaminhamento: { tentativas: 1 } });

    container.barramento.notificarObservadores(eventoEquipeFormada());
    await container.encerrar();

    expect(container.canais.publicador.publicadas.total).toBe(1);
    expect(container.canais.publicador.publicadas.todos[0]?.topico).toBe(
      'financeiro.equipe-formada',
    );
  });

  it('sem banco, registra no log os observadores que falharam e os demais seguem entregando', async () => {
    const container = criarContainer(config, undefined, { encaminhamento: { tentativas: 1 } });
    const falharam: string[] = [];
    container.logger.error = (dados: { observador?: string }) => {
      if (dados.observador) {
        falharam.push(dados.observador);
      }
    };
    container.barramento.adicionarObservador({
      nome: 'falho',
      interesses: '*',
      atualizar: () => Promise.reject(new Error('x')),
    });

    container.barramento.notificarObservadores(eventoRecomendacao());
    await container.encerrar();

    expect(falharam.sort()).toEqual([
      'auditoria-recomendacao',
      'encaminhador-eventos-projeto',
      'falho',
    ]);
  });
});

describe('criarContainer: observabilidade e configuração dinâmica', () => {
  const config = carregarConfig({ NODE_ENV: 'test', DB_USER: 'u', DB_PASSWORD: 's', DB_NAME: 'b' });

  it('registra as métricas de negócio, de cache e de configuração no registro do serviço', async () => {
    const container = criarContainer(config);

    const texto = await container.metricas.registro.metrics();
    await container.encerrar();

    for (const nome of [
      'cinebridge_recomendacao_duracao_segundos',
      'cinebridge_recomendacoes_geradas_total',
      'cinebridge_convites_total',
      'cinebridge_cache_recomendacoes_consultas_total',
      'cinebridge_cache_recomendacoes_entradas',
      'cinebridge_configuracao_revisao',
      'cinebridge_configuracao_estrategia_principal',
      'cinebridge_configuracao_cache_ttl_segundos',
      'cinebridge_configuracao_cache_maximo',
      'cinebridge_configuracao_amostragem_rastreamento',
      'cinebridge_recomendacao_precisao',
    ]) {
      expect(texto).toContain(nome);
    }
    expect(texto).toContain('servico="cinebridge-api"');
    expect(texto).toContain('cinebridge_configuracao_revisao{servico="cinebridge-api"} 0');
  });

  it('expõe o consumidor e o caso de uso da configuração dinâmica já ligados ao sistema', async () => {
    const container = criarContainer(config);

    expect(container.consumidorConfiguracao.fila).toMatch(/^governanca.cinebridge-api./);
    expect(container.consumidorConfiguracao.ativo).toBe(false);
    expect(
      container.aplicarConfiguracao.executar({
        revisao: 1,
        estrategiaPrincipal: 'regras-orcamento',
        cache: { ttlMs: 5_000, maximo: 10 },
        rastreamento: { amostragem: 0.5 },
        regra: 'teste',
        motivo: 'teste',
      }),
    ).toBe('aplicada');
    const texto = await container.metricas.registro.metrics();
    await container.encerrar();

    expect(texto).toContain('cinebridge_configuracao_revisao{servico="cinebridge-api"} 1');
    expect(texto).toContain('cinebridge_configuracao_cache_maximo{servico="cinebridge-api"} 10');
    expect(texto).toContain(
      'cinebridge_configuracao_amostragem_rastreamento{servico="cinebridge-api"} 0.5',
    );
  });

  it('usa o controle de amostragem informado', async () => {
    const controle = { razao: 0.3, definirRazao: () => undefined };
    const container = criarContainer(config, undefined, { controleAmostragem: controle });

    const texto = await container.metricas.registro.metrics();
    await container.encerrar();

    expect(texto).toContain(
      'cinebridge_configuracao_amostragem_rastreamento{servico="cinebridge-api"} 0.3',
    );
  });
});

describe('contexto de trace até o encaminhamento de eventos do projeto', () => {
  let ativo: RastreamentoEmMemoria;

  afterEach(async () => {
    await ativo.rastreamento.encerrar();
  });

  it('a publicação disparada por um evento no barramento carrega o traceparent da requisição', async () => {
    ativo = iniciarRastreamentoEmMemoria();
    const ambiente = criarAmbienteOrquestracao();
    const projetos = new RepositorioProjetosMemoria(ambiente.fabricas);
    const projeto = criarProjetoDemonstracao();
    await projetos.salvar(projeto);
    const instrumentacao = criarInstrumentacaoMensageria(
      criarMetricas({ servico: 'cinebridge-api' }),
    );
    const publicados: { traceparent: unknown; traceAtivo: string | undefined }[] = [];
    const encaminhador = new EncaminhadorEventosProjeto(projetos, {
      publicar: async () => {
        const headers: Record<string, unknown> = {};
        await instrumentacao.aoPublicar('atualizacoes-projetos', 'CONVITE_ENVIADO', headers, () => {
          publicados.push({
            traceparent: headers.traceparent,
            traceAtivo: trace.getActiveSpan()?.spanContext().traceId,
          });
          return Promise.resolve();
        });
      },
    });
    const barramento = new BarramentoEventosEmMemoria();
    barramento.adicionarObservador(encaminhador);

    const traceRequisicao = await executarComSpan('POST /projetos', {}, async (span) => {
      barramento.notificarObservadores(
        criarEvento(
          'CONVITE_ENVIADO',
          {
            conviteId: 'convite-1',
            projetoId: projeto.id,
            produtorId: projeto.produtorId,
            equipeId: 'equipe-1',
            papel: Papel.EDITOR,
            profissionalId: 'editora',
            expiraEm: '2026-11-29T15:30:00.000Z',
          },
          { origem: 'teste' },
        ),
      );
      await barramento.aguardarEntregas();
      return span.spanContext().traceId;
    });

    expect(publicados).toHaveLength(1);
    expect(String(publicados[0]?.traceparent)).toContain(traceRequisicao);
    expect(publicados[0]?.traceAtivo).toBeDefined();
  });
});
