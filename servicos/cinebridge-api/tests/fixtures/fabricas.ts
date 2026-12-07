import { DETALHES_PADRAO_AVALIACAO } from '../../src/application/avaliacao/projetos-avaliacao.js';
import type { CaixaMensagens } from '../../src/application/ports/canais-saida.js';
import { criarRegistroFabricas } from '../../src/container.js';
import { TipoCaptacao } from '../../src/domain/enums/tipo-captacao.js';
import { CaixaMensagensMemoria } from '../../src/infrastructure/notifications/canais-simulados.js';

export const DETALHES_PADRAO = DETALHES_PADRAO_AVALIACAO;

export function criarFabricas(caixa: CaixaMensagens = new CaixaMensagensMemoria()) {
  return criarRegistroFabricas({ caixa });
}

export const fabricasTeste = criarFabricas();

export const fabricaFiccao = fabricasTeste.para(TipoCaptacao.FICCAO);
