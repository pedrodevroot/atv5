const UNIDADES_MS: Readonly<Record<string, number>> = {
  ms: 1,
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
  y: 31_536_000_000,
};

const FORMATO = /^([0-9]+)(ms|s|m|h|d|w|y)$/;

export const FRACAO_COBERTURA = 0.9;

export function duracaoEmMs(duracao: string): number {
  const partes = FORMATO.exec(duracao);
  const unidade = partes?.[2] === undefined ? undefined : UNIDADES_MS[partes[2]];
  if (partes?.[1] === undefined || unidade === undefined) {
    throw new Error(`Duração inválida: ${duracao}`);
  }
  return Number(partes[1]) * unidade;
}

export function amostrasEsperadas(janela: string, passo: string): number {
  return duracaoEmMs(janela) / duracaoEmMs(passo);
}

export function coberturaSuficiente(amostras: number, janela: string, passo: string): boolean {
  return amostras * 10 >= FRACAO_COBERTURA * 10 * amostrasEsperadas(janela, passo);
}
