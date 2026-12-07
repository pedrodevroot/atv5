export interface AmostraMetrica {
  readonly rotulos: Readonly<Record<string, string>>;
  readonly valor: number;
}

export interface ConsultaMetricas {
  consultar(promql: string): Promise<AmostraMetrica[]>;
}
