import { Gauge } from 'prom-client';
import type {
  EstadoConfiguracao,
  MedidoresConfiguracao,
} from '../../application/ports/medidores-configuracao.js';
import type { Metricas } from '../observabilidade/metricas.js';

export const METRICA_CONFIGURACAO_REVISAO = 'cinebridge_configuracao_revisao';
export const METRICA_CONFIGURACAO_ESTRATEGIA = 'cinebridge_configuracao_estrategia_principal';
export const METRICA_CONFIGURACAO_CACHE_TTL = 'cinebridge_configuracao_cache_ttl_segundos';
export const METRICA_CONFIGURACAO_CACHE_MAXIMO = 'cinebridge_configuracao_cache_maximo';
export const METRICA_CONFIGURACAO_AMOSTRAGEM = 'cinebridge_configuracao_amostragem_rastreamento';

export class MedidoresConfiguracaoPrometheus implements MedidoresConfiguracao {
  private readonly revisao: Gauge;
  private readonly estrategiaPrincipal: Gauge<'estrategia'>;
  private readonly cacheTtl: Gauge;
  private readonly cacheMaximo: Gauge;
  private readonly amostragem: Gauge;

  constructor(
    metricas: Metricas,
    private readonly estrategias: readonly string[],
    inicial: EstadoConfiguracao,
  ) {
    const registers = [metricas.registro];
    this.revisao = new Gauge({
      name: METRICA_CONFIGURACAO_REVISAO,
      help: 'Revisão da configuração dinâmica aplicada (0 = valores do ambiente)',
      aggregator: 'min',
      registers,
    });
    this.estrategiaPrincipal = new Gauge({
      name: METRICA_CONFIGURACAO_ESTRATEGIA,
      help: 'Estratégia principal atual: 1 na estratégia em uso e 0 nas demais',
      labelNames: ['estrategia'],
      aggregator: 'max',
      registers,
    });
    this.cacheTtl = new Gauge({
      name: METRICA_CONFIGURACAO_CACHE_TTL,
      help: 'TTL atual do cache de recomendações em segundos',
      aggregator: 'max',
      registers,
    });
    this.cacheMaximo = new Gauge({
      name: METRICA_CONFIGURACAO_CACHE_MAXIMO,
      help: 'Capacidade atual do cache de recomendações',
      aggregator: 'max',
      registers,
    });
    this.amostragem = new Gauge({
      name: METRICA_CONFIGURACAO_AMOSTRAGEM,
      help: 'Razão atual de amostragem dos traces (0 a 1)',
      aggregator: 'min',
      registers,
    });
    this.atualizar(inicial);
  }

  atualizar(estado: EstadoConfiguracao): void {
    this.revisao.set(estado.revisao);
    for (const estrategia of new Set([...this.estrategias, estado.estrategiaPrincipal])) {
      this.estrategiaPrincipal.set(
        { estrategia },
        estrategia === estado.estrategiaPrincipal ? 1 : 0,
      );
    }
    this.cacheTtl.set(estado.cacheTtlMs / 1000);
    this.cacheMaximo.set(estado.cacheMaximo);
    this.amostragem.set(estado.amostragem);
  }
}
