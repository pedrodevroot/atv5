import { gerarProjetosSinteticos as gerar } from '../../src/application/avaliacao/projetos-avaliacao.js';
import type { Projeto } from '../../src/domain/entidades/projeto.js';
import { DETALHES_PADRAO, fabricasTeste } from './fabricas.js';

export function gerarProjetosSinteticos(total: number, semente = 7): Projeto[] {
  return gerar(total, semente, fabricasTeste, DETALHES_PADRAO);
}
