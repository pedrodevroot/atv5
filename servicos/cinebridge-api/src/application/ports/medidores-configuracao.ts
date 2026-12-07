export interface EstadoConfiguracao {
  readonly revisao: number;
  readonly estrategiaPrincipal: string;
  readonly cacheTtlMs: number;
  readonly cacheMaximo: number;
  readonly amostragem: number;
}

export interface MedidoresConfiguracao {
  atualizar(estado: EstadoConfiguracao): void;
}
