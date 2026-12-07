export interface AtributosMedicao {
  readonly candidatos?: number;
}

export interface MedidorRecomendacao {
  medir<T>(estrategia: string, acao: () => T, atributos?: AtributosMedicao): T;
}

export const SEM_MEDIDOR_RECOMENDACAO: MedidorRecomendacao = {
  medir: (_estrategia, acao) => acao(),
};
