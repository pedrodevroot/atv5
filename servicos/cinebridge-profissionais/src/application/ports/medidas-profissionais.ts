export interface ContagemEspecialidade {
  readonly especialidade: string;
  readonly total: number;
}

export interface MedidasProfissionais {
  contar(): Promise<number>;
  contarPorEspecialidade(): Promise<readonly ContagemEspecialidade[]>;
}
