import { SpanKind } from '@opentelemetry/api';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ColetorMetricasNegocio } from '../../../../src/application/observers/coletor-metricas-negocio.js';
import { CacheRecomendacoes } from '../../../../src/application/strategies/decoradores/cache-decorator.js';
import type { EventoRecomendacao } from '../../../../src/domain/eventos/evento-recomendacao.js';
import {
  BUCKETS_RECOMENDACAO_SEGUNDOS,
  METRICA_RECOMENDACAO_DURACAO,
  MedidorRecomendacaoPrometheus,
} from '../../../../src/infrastructure/metricas/medidor-recomendacao-prometheus.js';
import {
  METRICA_CACHE_CONSULTAS,
  METRICA_CACHE_ENTRADAS,
  criarContadorConsultasCache,
  registrarMedidorEntradasCache,
} from '../../../../src/infrastructure/metricas/metricas-cache.js';
import {
  METRICA_CONFIGURACAO_AMOSTRAGEM,
  METRICA_CONFIGURACAO_CACHE_MAXIMO,
  METRICA_CONFIGURACAO_CACHE_TTL,
  METRICA_CONFIGURACAO_ESTRATEGIA,
  METRICA_CONFIGURACAO_REVISAO,
  MedidoresConfiguracaoPrometheus,
} from '../../../../src/infrastructure/metricas/metricas-configuracao.js';
import {
  METRICA_CONVITES,
  METRICA_RECOMENDACOES_GERADAS,
  criarRegistroMetricasNegocio,
} from '../../../../src/infrastructure/metricas/metricas-negocio.js';
import { criarMetricas } from '../../../../src/infrastructure/observabilidade/metricas.js';
import { valorMetrica as valor } from '../observabilidade/apoio-metricas.js';
import {
  iniciarRastreamentoEmMemoria,
  type RastreamentoEmMemoria,
} from '../observabilidade/apoio-rastreamento.js';

describe('métricas de negócio da api', () => {
  let metricas: ReturnType<typeof criarMetricas>;

  beforeEach(() => {
    metricas = criarMetricas({ servico: 'cinebridge-api' });
  });

  it('zera as séries de recomendações e de convites na partida', async () => {
    criarRegistroMetricasNegocio(metricas, ['regras-orcamento', 'similaridade-cosseno']);

    expect(
      await valor(metricas, METRICA_RECOMENDACOES_GERADAS, { estrategia: 'regras-orcamento' }),
    ).toBe(0);
    for (const evento of ['enviado', 'aceito', 'recusado', 'expirado']) {
      expect(await valor(metricas, METRICA_CONVITES, { evento })).toBe(0);
    }
  });

  it('o coletor converte os eventos do barramento em contadores', async () => {
    const registro = criarRegistroMetricasNegocio(metricas);
    const coletor = new ColetorMetricasNegocio(registro);
    const evento = (tipo: string, dados: object = {}) =>
      ({ tipo, dados }) as unknown as EventoRecomendacao;

    await coletor.atualizar(evento('RECOMENDACAO_GERADA', { estrategia: 'regras-orcamento' }));
    await coletor.atualizar(evento('CONVITE_ENVIADO'));
    await coletor.atualizar(evento('CONVITE_ENVIADO'));
    await coletor.atualizar(evento('CONVITE_ACEITO'));
    await coletor.atualizar(evento('CONVITE_RECUSADO'));
    await coletor.atualizar(evento('CONVITE_EXPIRADO'));
    await coletor.atualizar(evento('EQUIPE_CONFIRMADA'));

    expect(coletor.nome).toBe('coletor-metricas-negocio');
    expect(coletor.interesses).toContain('CONVITE_EXPIRADO');
    expect(
      await valor(metricas, METRICA_RECOMENDACOES_GERADAS, { estrategia: 'regras-orcamento' }),
    ).toBe(1);
    expect(await valor(metricas, METRICA_CONVITES, { evento: 'enviado' })).toBe(2);
    expect(await valor(metricas, METRICA_CONVITES, { evento: 'aceito' })).toBe(1);
    expect(await valor(metricas, METRICA_CONVITES, { evento: 'recusado' })).toBe(1);
    expect(await valor(metricas, METRICA_CONVITES, { evento: 'expirado' })).toBe(1);
  });

  it('conta acertos e falhas do cache e expõe o número de entradas', async () => {
    const contar = criarContadorConsultasCache(metricas);
    const cache = new CacheRecomendacoes({ ttlMs: 1_000, maximo: 5 });
    registrarMedidorEntradasCache(metricas, cache);

    expect(await valor(metricas, METRICA_CACHE_CONSULTAS, { resultado: 'acerto' })).toBe(0);
    contar('acerto');
    contar('falha');
    contar('falha');
    cache.guardar('a', new Map());
    cache.guardar('b', new Map());

    expect(await valor(metricas, METRICA_CACHE_CONSULTAS, { resultado: 'acerto' })).toBe(1);
    expect(await valor(metricas, METRICA_CACHE_CONSULTAS, { resultado: 'falha' })).toBe(2);
    expect(await valor(metricas, METRICA_CACHE_ENTRADAS, {})).toBe(2);
  });

  it('publica a configuração dinâmica inicial e a atualiza', async () => {
    const medidores = new MedidoresConfiguracaoPrometheus(
      metricas,
      ['regras-orcamento', 'recomendador-do-tipo'],
      {
        revisao: 0,
        estrategiaPrincipal: 'recomendador-do-tipo',
        cacheTtlMs: 60_000,
        cacheMaximo: 500,
        amostragem: 1,
      },
    );

    expect(await valor(metricas, METRICA_CONFIGURACAO_REVISAO, {})).toBe(0);
    expect(
      await valor(metricas, METRICA_CONFIGURACAO_ESTRATEGIA, {
        estrategia: 'recomendador-do-tipo',
      }),
    ).toBe(1);
    expect(await valor(metricas, METRICA_CONFIGURACAO_CACHE_TTL, {})).toBe(60);

    medidores.atualizar({
      revisao: 3,
      estrategiaPrincipal: 'regras-orcamento',
      cacheTtlMs: 10_000,
      cacheMaximo: 50,
      amostragem: 0.25,
    });

    expect(await valor(metricas, METRICA_CONFIGURACAO_REVISAO, {})).toBe(3);
    expect(
      await valor(metricas, METRICA_CONFIGURACAO_ESTRATEGIA, { estrategia: 'regras-orcamento' }),
    ).toBe(1);
    expect(
      await valor(metricas, METRICA_CONFIGURACAO_ESTRATEGIA, {
        estrategia: 'recomendador-do-tipo',
      }),
    ).toBe(0);
    expect(await valor(metricas, METRICA_CONFIGURACAO_CACHE_TTL, {})).toBe(10);
    expect(await valor(metricas, METRICA_CONFIGURACAO_CACHE_MAXIMO, {})).toBe(50);
    expect(await valor(metricas, METRICA_CONFIGURACAO_AMOSTRAGEM, {})).toBe(0.25);
  });
});

describe('MedidorRecomendacaoPrometheus', () => {
  let ativo: RastreamentoEmMemoria;

  beforeEach(() => {
    ativo = iniciarRastreamentoEmMemoria();
  });

  afterEach(async () => {
    await ativo.rastreamento.encerrar();
  });

  it('mede a duração por estratégia e cria o span "recomendar <estrategia>"', async () => {
    const metricas = criarMetricas({ servico: 'cinebridge-api' });
    const tempos = [10_000, 10_250];
    const medidor = new MedidorRecomendacaoPrometheus(metricas, () => tempos.shift() ?? 0);

    const retorno = medidor.medir('regras-orcamento', () => 42, { candidatos: 7 });

    expect(retorno).toBe(42);
    expect(
      await valor(
        metricas,
        METRICA_RECOMENDACAO_DURACAO,
        { estrategia: 'regras-orcamento' },
        `${METRICA_RECOMENDACAO_DURACAO}_sum`,
      ),
    ).toBeCloseTo(0.25);
    expect(BUCKETS_RECOMENDACAO_SEGUNDOS).toEqual([
      0.005, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 3, 5, 10,
    ]);
    const span = ativo.exportador.getFinishedSpans().find((s) => s.name.startsWith('recomendar'));
    expect(span?.name).toBe('recomendar regras-orcamento');
    expect(span?.kind).toBe(SpanKind.INTERNAL);
    expect(span?.attributes).toMatchObject({ estrategia: 'regras-orcamento', candidatos: 7 });
  });

  it('registra a falha no span e ainda observa a duração', async () => {
    const metricas = criarMetricas({ servico: 'cinebridge-api' });
    const medidor = new MedidorRecomendacaoPrometheus(metricas);

    expect(() =>
      medidor.medir('regras-orcamento', () => {
        throw new Error('quebrou');
      }),
    ).toThrow('quebrou');

    expect(
      await valor(
        metricas,
        METRICA_RECOMENDACAO_DURACAO,
        { estrategia: 'regras-orcamento' },
        `${METRICA_RECOMENDACAO_DURACAO}_count`,
      ),
    ).toBe(1);
    const span = ativo.exportador.getFinishedSpans().find((s) => s.name.startsWith('recomendar'));
    expect(span?.status.code).toBe(2);
    expect(span?.attributes.candidatos).toBeUndefined();
  });
});
