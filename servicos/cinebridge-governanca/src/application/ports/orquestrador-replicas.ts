export interface ReplicaServico {
  readonly id: string;
  readonly nome: string;
  readonly servico: string;
  readonly ativa: boolean;
}

export interface OrquestradorReplicas {
  listar(): Promise<ReplicaServico[]>;
  criar(servico: string): Promise<ReplicaServico>;
  removerTodas(servico: string): Promise<string[]>;
  adotar(): Promise<ReplicaServico[]>;
  encerrarTodas(): Promise<string[]>;
}
