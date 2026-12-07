import { Gauge } from 'prom-client';
import { avaliarPrecisao } from '../../application/avaliacao/precisao.js';
import { gerarProjetosSinteticos } from '../../application/avaliacao/projetos-avaliacao.js';
import type { RegistroFabricas } from '../../application/familias/registro-fabricas.js';
import type { EstrategiaRecomendacao } from '../../application/strategies/estrategia-recomendacao.js';
import { resolverParametros } from '../../application/strategies/parametros-recomendacao.js';
import type { RegistroEstrategias } from '../../application/strategies/registro-estrategias.js';
import { ESTRATEGIA_DO_TIPO } from '../../contratos/configuracao-dinamica.js';
import { gerarCadastroComQualidade } from '../database/seeds/gerador-cadastro.js';
import type { Metricas } from '../observabilidade/metricas.js';

export const METRICA_RECOMENDACAO_PRECISAO = 'cinebridge_recomendacao_precisao';
export const PRECISAO_K = 5;
export const PRECISAO_FRACAO_RELEVANTES = 0.1;
export const PRECISAO_SEMENTE_CADASTRO = 2026;
export const PRECISAO_SEMENTE_PROJETOS = 7;

export interface OpcoesPrecisao {
  readonly estrategias: RegistroEstrategias;
  readonly fabricas: RegistroFabricas;
  readonly amostraProfissionais: number;
  readonly amostraProjetos: number;
}

export interface ResultadoMedicaoPrecisao {
  readonly precisoes: Readonly<Record<string, number>>;
  readonly duracaoMs: number;
}

export function registrarMedidorPrecisao(metricas: Metricas): Gauge<'estrategia'> {
  return new Gauge({
    name: METRICA_RECOMENDACAO_PRECISAO,
    help: 'Precision@5 de cada estratégia numa amostra sintética determinística',
    labelNames: ['estrategia'],
    aggregator: 'max',
    registers: [metricas.registro],
  });
}

export function calcularPrecisaoPorEstrategia(
  opcoes: OpcoesPrecisao,
  relogio: () => number = () => performance.now(),
): ResultadoMedicaoPrecisao {
  const inicio = relogio();
  const recomendadorDoTipo: EstrategiaRecomendacao = {
    nome: ESTRATEGIA_DO_TIPO,
    descricao: 'Usa o recomendador fabricado para o tipo de cada projeto.',
    recomendar: (projeto, profissionais, parametros) =>
      opcoes.fabricas
        .para(projeto.tipoCaptacao)
        .criarRecomendador()
        .recomendar(projeto, profissionais, parametros),
  };
  const estrategias = [...opcoes.estrategias.listar(), recomendadorDoTipo];
  const resultados = avaliarPrecisao({
    cadastro: gerarCadastroComQualidade(opcoes.amostraProfissionais, PRECISAO_SEMENTE_CADASTRO),
    projetos: gerarProjetosSinteticos(
      opcoes.amostraProjetos,
      PRECISAO_SEMENTE_PROJETOS,
      opcoes.fabricas,
    ),
    k: PRECISAO_K,
    fracaoRelevantes: PRECISAO_FRACAO_RELEVANTES,
    configuracoes: estrategias.map((estrategia) => ({
      rotulo: estrategia.nome,
      estrategia,
      parametros: resolverParametros(),
    })),
  });
  return {
    precisoes: Object.fromEntries(resultados.map((item) => [item.rotulo, item.precisao])),
    duracaoMs: relogio() - inicio,
  };
}

export function medirPrecisao(
  medidor: Gauge<'estrategia'>,
  opcoes: OpcoesPrecisao,
): ResultadoMedicaoPrecisao {
  const resultado = calcularPrecisaoPorEstrategia(opcoes);
  for (const [estrategia, precisao] of Object.entries(resultado.precisoes)) {
    medidor.set({ estrategia }, precisao);
  }
  return resultado;
}
