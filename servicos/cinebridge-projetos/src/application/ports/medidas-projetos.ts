export interface ProjetosPorGeneroStatus {
  readonly genero: string;
  readonly status: string;
  readonly total: number;
}

export interface ProjetosAtivosPorGenero {
  readonly genero: string;
  readonly total: number;
}

export interface ReceitaPorGenero {
  readonly genero: string;
  readonly valor: number;
}

export interface ResumoMetricasProjetos {
  readonly distribuicao: readonly ProjetosPorGeneroStatus[];
  readonly ativos: readonly ProjetosAtivosPorGenero[];
  readonly receitaPotencial: readonly ReceitaPorGenero[];
  readonly formacaoMediaSegundos: number | undefined;
  readonly equipesFormadas: number;
}

export interface MedidasProjetos {
  resumoMetricas(): Promise<ResumoMetricasProjetos>;
}
