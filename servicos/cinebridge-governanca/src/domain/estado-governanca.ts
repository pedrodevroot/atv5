export interface ConfiguracaoCache {
  readonly ttlMs: number;
  readonly maximo: number;
}

export interface EstadoGovernanca {
  readonly revisao: number;
  readonly estrategiaPrincipal: string | null;
  readonly cache: ConfiguracaoCache;
  readonly rastreamento: { readonly amostragem: number };
  readonly ultimaAcao: Readonly<Record<string, string>>;
}

export interface AlteracaoConfiguracao {
  readonly estrategiaPrincipal?: string | null;
  readonly cache?: ConfiguracaoCache;
  readonly rastreamento?: { readonly amostragem: number };
}

export const CACHE_TTL_INICIAL_MS = 60_000;
export const CACHE_MAXIMO_INICIAL = 500;
export const AMOSTRAGEM_INICIAL = 1;

export const ESTADO_INICIAL: EstadoGovernanca = {
  revisao: 0,
  estrategiaPrincipal: null,
  cache: { ttlMs: CACHE_TTL_INICIAL_MS, maximo: CACHE_MAXIMO_INICIAL },
  rastreamento: { amostragem: AMOSTRAGEM_INICIAL },
  ultimaAcao: {},
};

export function chaveAcao(regra: string, alvo?: string): string {
  return alvo === undefined ? regra : `${regra}:${alvo}`;
}

export function intervaloVencido(
  estado: EstadoGovernanca,
  chave: string,
  agora: Date,
  intervaloMs: number,
): boolean {
  const ultima = estado.ultimaAcao[chave];
  if (ultima === undefined) {
    return true;
  }
  const instante = Date.parse(ultima);
  return Number.isNaN(instante) || agora.getTime() - instante > intervaloMs;
}

export function aplicarAlteracao(
  estado: EstadoGovernanca,
  alteracao: AlteracaoConfiguracao,
): EstadoGovernanca {
  return {
    ...estado,
    revisao: estado.revisao + 1,
    ...(alteracao.estrategiaPrincipal === undefined
      ? {}
      : { estrategiaPrincipal: alteracao.estrategiaPrincipal }),
    ...(alteracao.cache === undefined ? {} : { cache: { ...alteracao.cache } }),
    ...(alteracao.rastreamento === undefined
      ? {}
      : { rastreamento: { ...alteracao.rastreamento } }),
  };
}

export function registrarAcao(
  estado: EstadoGovernanca,
  chave: string,
  agora: Date,
): EstadoGovernanca {
  return { ...estado, ultimaAcao: { ...estado.ultimaAcao, [chave]: agora.toISOString() } };
}

export function definirValoresIniciais(
  estado: EstadoGovernanca,
  valores: {
    readonly ttlMs?: number | undefined;
    readonly maximo?: number | undefined;
    readonly amostragem?: number | undefined;
  },
): EstadoGovernanca {
  if (estado.revisao > 0) {
    return estado;
  }
  return {
    ...estado,
    cache: {
      ttlMs: valores.ttlMs ?? estado.cache.ttlMs,
      maximo: valores.maximo ?? estado.cache.maximo,
    },
    rastreamento: { amostragem: valores.amostragem ?? estado.rastreamento.amostragem },
  };
}
