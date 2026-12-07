import type { Acao, ResultadoAvaliacao } from '../../domain/regras/decisao.js';

export interface MedidoresGovernanca {
  contarAvaliacao(regra: string, resultado: ResultadoAvaliacao): void;
  contarAcao(regra: string, acao: Acao): void;
  definirReplicas(servico: string, quantidade: number): void;
  definirRevisao(revisao: number): void;
}
