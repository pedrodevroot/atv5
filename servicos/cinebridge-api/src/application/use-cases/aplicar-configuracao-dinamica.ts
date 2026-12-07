import type { ConfiguracaoDinamica } from '../../contratos/configuracao-dinamica.js';
import type { ControleAmostragem } from '../ports/controle-amostragem.js';
import type { Logger } from '../ports/logger.js';
import type { MedidoresConfiguracao } from '../ports/medidores-configuracao.js';
import type { ParametrosCache } from '../strategies/decoradores/cache-decorator.js';

export interface EstrategiaPrincipalAjustavel {
  readonly estrategiaPrincipal: string;
  definirEstrategiaPrincipal(nome: string | null): void;
}

export interface CacheAjustavel {
  readonly ttlMs: number;
  readonly maximo: number;
  reconfigurar(parametros: ParametrosCache): void;
}

export interface DependenciasConfiguracaoDinamica {
  readonly sistema: EstrategiaPrincipalAjustavel;
  readonly cache: CacheAjustavel;
  readonly amostragem: ControleAmostragem;
  readonly medidores: MedidoresConfiguracao;
  readonly logger: Logger;
}

export type ResultadoConfiguracao = 'aplicada' | 'ignorada';

export class AplicarConfiguracaoDinamica {
  private revisaoAtual = 0;

  constructor(private readonly dependencias: DependenciasConfiguracaoDinamica) {}

  get revisao(): number {
    return this.revisaoAtual;
  }

  executar(configuracao: ConfiguracaoDinamica): ResultadoConfiguracao {
    const { sistema, cache, amostragem, medidores, logger } = this.dependencias;
    if (configuracao.revisao <= this.revisaoAtual) {
      logger.info(
        { revisao: configuracao.revisao, revisaoAtual: this.revisaoAtual },
        'Configuração dinâmica ignorada: revisão já aplicada',
      );
      return 'ignorada';
    }

    const antes = {
      revisao: this.revisaoAtual,
      estrategiaPrincipal: sistema.estrategiaPrincipal,
      cache: { ttlMs: cache.ttlMs, maximo: cache.maximo },
      amostragem: amostragem.razao,
    };

    sistema.definirEstrategiaPrincipal(configuracao.estrategiaPrincipal);
    cache.reconfigurar(configuracao.cache);
    amostragem.definirRazao(configuracao.rastreamento.amostragem);
    this.revisaoAtual = configuracao.revisao;

    const depois = {
      revisao: this.revisaoAtual,
      estrategiaPrincipal: sistema.estrategiaPrincipal,
      cache: { ttlMs: cache.ttlMs, maximo: cache.maximo },
      amostragem: amostragem.razao,
    };
    medidores.atualizar({
      revisao: depois.revisao,
      estrategiaPrincipal: depois.estrategiaPrincipal,
      cacheTtlMs: depois.cache.ttlMs,
      cacheMaximo: depois.cache.maximo,
      amostragem: depois.amostragem,
    });
    logger.info(
      {
        revisao: configuracao.revisao,
        regra: configuracao.regra,
        motivo: configuracao.motivo,
        antes,
        depois,
      },
      'Configuração dinâmica aplicada',
    );
    return 'aplicada';
  }
}
