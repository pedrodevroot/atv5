export interface EntradaAuditoria {
  readonly timestamp: string;
  readonly regra: string;
  readonly acao: string;
  readonly motivo: string;
  readonly medicao: Readonly<Record<string, unknown>>;
  readonly antes: Readonly<Record<string, unknown>>;
  readonly depois: Readonly<Record<string, unknown>>;
  readonly revisao: number;
  readonly traceId?: string;
}

export interface RegistroAuditoria {
  registrar(entrada: EntradaAuditoria): Promise<void>;
  listar(limite: number): Promise<EntradaAuditoria[]>;
}
