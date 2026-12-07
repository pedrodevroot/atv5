export interface PedidoExclusaoLogs {
  readonly seletor: string;
  readonly inicio: Date;
  readonly fim: Date;
}

export interface RotacaoLogs {
  solicitarExclusao(pedido: PedidoExclusaoLogs): Promise<void>;
}
