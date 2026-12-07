export type AtributosAcao = Readonly<Record<string, string | number>>;

export interface RastreadorAcoes {
  executar<T>(
    nome: string,
    atributos: AtributosAcao,
    acao: (traceId: string | undefined) => Promise<T>,
  ): Promise<T>;
}
