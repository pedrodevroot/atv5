import { describe, expect, it, vi } from 'vitest';
import { ErroAplicacao } from '../../../../src/application/erros/erro-aplicacao.js';
import type { Logger } from '../../../../src/application/ports/logger.js';
import type { EstadoConfiguracao } from '../../../../src/application/ports/medidores-configuracao.js';
import {
  AplicarConfiguracaoDinamica,
  type CacheAjustavel,
  type EstrategiaPrincipalAjustavel,
} from '../../../../src/application/use-cases/aplicar-configuracao-dinamica.js';
import type { ConfiguracaoDinamica } from '../../../../src/contratos/configuracao-dinamica.js';

function configuracao(parcial: Partial<ConfiguracaoDinamica> = {}): ConfiguracaoDinamica {
  return {
    revisao: 1,
    estrategiaPrincipal: 'regras-orcamento',
    cache: { ttlMs: 5_000, maximo: 20 },
    rastreamento: { amostragem: 0.5 },
    regra: 'latencia-p95',
    motivo: 'p95 acima do limite',
    ...parcial,
  };
}

function montar() {
  const estado = { principal: 'recomendador-do-tipo' };
  const definirEstrategia = vi.fn((nome: string | null) => {
    if (nome === 'inexistente') {
      throw new ErroAplicacao('ESTRATEGIA_DESCONHECIDA', 'Estratégia desconhecida');
    }
    estado.principal = nome ?? 'recomendador-do-tipo';
  });
  const sistema: EstrategiaPrincipalAjustavel = {
    get estrategiaPrincipal() {
      return estado.principal;
    },
    definirEstrategiaPrincipal: (nome) => {
      definirEstrategia(nome);
    },
  };
  const reconfigurar = vi.fn();
  const cache: CacheAjustavel = {
    ttlMs: 60_000,
    maximo: 500,
    reconfigurar: (parametros) => {
      reconfigurar(parametros);
      Object.assign(cache, parametros);
    },
  };
  const definirRazao = vi.fn();
  const amostragem = {
    razao: 1,
    definirRazao: (razao: number) => {
      definirRazao(razao);
      amostragem.razao = razao;
    },
  };
  const atualizar = vi.fn<(estado: EstadoConfiguracao) => void>();
  const info = vi.fn();
  const logger = { info, warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger;
  const aplicar = new AplicarConfiguracaoDinamica({
    sistema,
    cache,
    amostragem,
    medidores: { atualizar },
    logger,
  });
  return { aplicar, definirEstrategia, reconfigurar, definirRazao, atualizar, info };
}

describe('AplicarConfiguracaoDinamica', () => {
  it('aplica estratégia, cache e amostragem, atualiza os medidores e registra antes e depois', () => {
    const { aplicar, definirEstrategia, reconfigurar, definirRazao, atualizar, info } = montar();

    expect(aplicar.revisao).toBe(0);
    expect(aplicar.executar(configuracao())).toBe('aplicada');

    expect(definirEstrategia).toHaveBeenCalledWith('regras-orcamento');
    expect(reconfigurar).toHaveBeenCalledWith({ ttlMs: 5_000, maximo: 20 });
    expect(definirRazao).toHaveBeenCalledWith(0.5);
    expect(aplicar.revisao).toBe(1);
    expect(atualizar).toHaveBeenCalledWith({
      revisao: 1,
      estrategiaPrincipal: 'regras-orcamento',
      cacheTtlMs: 5_000,
      cacheMaximo: 20,
      amostragem: 0.5,
    });
    const [dados, mensagem] = info.mock.calls[0] as [Record<string, unknown>, string];
    expect(mensagem).toBe('Configuração dinâmica aplicada');
    expect(dados).toMatchObject({
      revisao: 1,
      regra: 'latencia-p95',
      motivo: 'p95 acima do limite',
      antes: { revisao: 0, estrategiaPrincipal: 'recomendador-do-tipo', amostragem: 1 },
      depois: { revisao: 1, estrategiaPrincipal: 'regras-orcamento', amostragem: 0.5 },
    });
  });

  it('ignora revisão menor ou igual à atual sem efeitos colaterais', () => {
    const { aplicar, definirEstrategia, reconfigurar, atualizar } = montar();
    aplicar.executar(configuracao({ revisao: 4 }));
    definirEstrategia.mockClear();
    reconfigurar.mockClear();
    atualizar.mockClear();

    expect(aplicar.executar(configuracao({ revisao: 4 }))).toBe('ignorada');
    expect(aplicar.executar(configuracao({ revisao: 2 }))).toBe('ignorada');

    expect(definirEstrategia).not.toHaveBeenCalled();
    expect(reconfigurar).not.toHaveBeenCalled();
    expect(atualizar).not.toHaveBeenCalled();
    expect(aplicar.revisao).toBe(4);
  });

  it('estratégia desconhecida lança antes de qualquer efeito e mantém a revisão', () => {
    const { aplicar, reconfigurar, definirRazao, atualizar } = montar();

    expect(() => aplicar.executar(configuracao({ estrategiaPrincipal: 'inexistente' }))).toThrow(
      ErroAplicacao,
    );

    expect(reconfigurar).not.toHaveBeenCalled();
    expect(definirRazao).not.toHaveBeenCalled();
    expect(atualizar).not.toHaveBeenCalled();
    expect(aplicar.revisao).toBe(0);
  });

  it('estrategiaPrincipal nula volta ao recomendador do tipo', () => {
    const { aplicar, atualizar } = montar();
    aplicar.executar(configuracao({ revisao: 1 }));

    aplicar.executar(configuracao({ revisao: 2, estrategiaPrincipal: null }));

    expect(atualizar).toHaveBeenLastCalledWith(
      expect.objectContaining({ revisao: 2, estrategiaPrincipal: 'recomendador-do-tipo' }),
    );
  });
});
