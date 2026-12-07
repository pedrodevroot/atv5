import { describe, expect, it } from 'vitest';
import { AuditoriaRecomendacao } from '../../../src/application/observers/auditoria-recomendacao.js';
import type { Observador } from '../../../src/application/ports/observador.js';
import { SistemaRecomendacao } from '../../../src/application/sistema-recomendacao.js';
import { criarCanaisSaida } from '../../../src/container.js';
import { Papel } from '../../../src/domain/enums/papel.js';
import { BarramentoEventosEmMemoria } from '../../../src/infrastructure/messaging/barramento-eventos-memoria.js';
import { criarProjetoDemonstracao } from '../../fixtures/cadastro-demonstracao.js';
import { criarFabricas } from '../../fixtures/fabricas.js';
import { criarAmbienteOrquestracao, relogioFixo } from '../../fixtures/orquestracao.js';

function criarSistema() {
  const { repositorio, registro, parametros } = criarAmbienteOrquestracao();
  const barramento = new BarramentoEventosEmMemoria();
  const canais = criarCanaisSaida();
  const sistema = new SistemaRecomendacao({
    repositorio,
    fabricas: criarFabricas(canais.caixa),
    estrategias: registro,
    sujeito: barramento,
    parametros,
    relogio: relogioFixo,
  });
  return { sistema, barramento, registro, canais };
}

describe('SistemaRecomendacao: estratégia principal dinâmica', () => {
  it('começa no recomendador do tipo e aceita trocar e voltar', () => {
    const { sistema } = criarSistema();

    expect(sistema.estrategiaPrincipal).toBe('recomendador-do-tipo');
    sistema.definirEstrategiaPrincipal('regras-orcamento');
    expect(sistema.estrategiaPrincipal).toBe('regras-orcamento');
    sistema.definirEstrategiaPrincipal(null);
    expect(sistema.estrategiaPrincipal).toBe('recomendador-do-tipo');
    sistema.definirEstrategiaPrincipal('regras-orcamento');
    sistema.definirEstrategiaPrincipal('recomendador-do-tipo');
    expect(sistema.estrategiaPrincipal).toBe('recomendador-do-tipo');
  });

  it('recusa estratégia desconhecida sem alterar a atual', () => {
    const { sistema } = criarSistema();
    sistema.definirEstrategiaPrincipal('regras-orcamento');

    let codigo: unknown;
    try {
      sistema.definirEstrategiaPrincipal('inexistente');
    } catch (erro) {
      codigo = (erro as { codigo?: unknown }).codigo;
    }

    expect(codigo).toBe('ESTRATEGIA_DESCONHECIDA');
    expect(sistema.estrategiaPrincipal).toBe('regras-orcamento');
  });

  it('a sugestão usa a principal enquanto existir e volta à regra por orçamento depois', () => {
    const { sistema } = criarSistema();
    const padrao = sistema.estrategiaSugerida('FICCAO', 500_000);

    sistema.definirEstrategiaPrincipal('filtragem-colaborativa');
    expect(sistema.estrategiaSugerida('FICCAO', 500_000)).toBe('filtragem-colaborativa');
    expect(sistema.estrategiaSugerida('DOCUMENTARIO', 10)).toBe('filtragem-colaborativa');

    sistema.definirEstrategiaPrincipal(null);
    expect(sistema.estrategiaSugerida('FICCAO', 500_000)).toBe(padrao);
  });
});

describe('SistemaRecomendacao (classe do diagrama)', () => {
  it('definirEstrategia troca o algoritmo e executarRecomendacao aplica a estratégia atual', async () => {
    const { sistema, registro } = criarSistema();
    const diretor = async () =>
      (await sistema.executarRecomendacao(criarProjetoDemonstracao())).equipes[0]?.membro(
        Papel.DIRETOR,
      )?.profissional.nome;

    expect(sistema.estrategia).toBeUndefined();
    expect(await diretor()).toBe('Helena Técnica');

    sistema.definirEstrategia('regras-orcamento');
    expect(await diretor()).toBe('Caio Local');

    sistema.definirEstrategia(registro.obter('filtragem-colaborativa'));
    expect(await diretor()).toBe('Marta Consagrada');
  });

  it('sem estratégia escolhida usa o recomendador fabricado para o tipo do projeto', async () => {
    const { sistema } = criarSistema();
    sistema.definirEstrategia('regras-orcamento');
    sistema.usarEstrategiaDoTipo();

    const resultado = await sistema.executarRecomendacao(
      criarProjetoDemonstracao('recomendador-ficcao'),
    );

    expect(sistema.estrategia).toBeUndefined();
    expect(resultado.estrategia).toBe('recomendador-ficcao');
    expect(resultado.equipes[0]?.membro(Papel.DIRETOR)?.profissional.nome).toBe('Helena Técnica');
  });

  it('notifica os observadores adicionados a cada recomendação gerada', async () => {
    const { sistema, barramento } = criarSistema();
    const canais = criarCanaisSaida();
    const auditoria = new AuditoriaRecomendacao(canais.auditoria);
    const recebidos: string[] = [];
    const contador: Observador = {
      nome: 'contador',
      interesses: '*',
      atualizar: (evento) => {
        recebidos.push(evento.tipo);
        return Promise.resolve();
      },
    };
    sistema.adicionarObservador(auditoria);
    sistema.adicionarObservador(contador);

    await sistema.executarRecomendacao(criarProjetoDemonstracao());
    await barramento.aguardarEntregas();
    sistema.removerObservador(contador);
    await sistema.executarRecomendacao(criarProjetoDemonstracao());
    await barramento.aguardarEntregas();

    expect(recebidos).toEqual(['RECOMENDACAO_GERADA']);
    expect(canais.auditoria.entradas.total).toBe(2);
  });

  it('recusa estratégia desconhecida', () => {
    const { sistema } = criarSistema();

    expect(() => {
      sistema.definirEstrategia('aleatoria');
    }).toThrow(expect.objectContaining({ codigo: 'ESTRATEGIA_DESCONHECIDA' }) as Error);
  });
});
