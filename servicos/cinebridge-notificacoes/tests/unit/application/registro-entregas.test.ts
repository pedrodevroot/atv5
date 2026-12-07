import { describe, expect, it } from 'vitest';
import { NotificadorEmail } from '../../../src/application/notificador-email.js';
import { NotificadorInterno } from '../../../src/application/notificador-interno.js';
import type { MensagemRecebida } from '../../../src/application/ports/observador-mensagem.js';
import type { EventoProjeto } from '../../../src/contratos/eventos-projetos.js';
import {
  METRICA_NOTIFICACOES_ENTREGAS,
  criarRegistroEntregas,
} from '../../../src/infrastructure/metricas/metricas-notificacoes.js';
import { criarMetricas } from '../../../src/infrastructure/observabilidade/metricas.js';
import { DETALHES_POR_MOTIVO, criarEventoProjeto } from '../fixtures/eventos-projetos.js';
import { RepositorioEmMemoria } from '../fixtures/repositorio-em-memoria.js';
import { criarLoggerFalso } from '../infrastructure/mensageria/dubles-rabbitmq.js';
import { valorMetrica } from '../infrastructure/observabilidade/apoio-metricas.js';

function mensagem(evento: EventoProjeto, reentregue = false): MensagemRecebida<EventoProjeto> {
  return {
    fila: 'eventos-projetos',
    conteudo: evento,
    propriedades: { messageId: evento.id, headers: {} },
    reentregue,
  };
}

const EVENTO = criarEventoProjeto({
  id: 'saida-1',
  tipo: 'PROJETO_CRIADO',
  status: 'CRIADO',
  motivo: 'RECOMENDACAO_GERADA',
  detalhe: DETALHES_POR_MOTIVO.RECOMENDACAO_GERADA,
});

function montar() {
  const metricas = criarMetricas({ servico: 'cinebridge-notificacoes' });
  const registro = criarRegistroEntregas(metricas);
  const repositorio = new RepositorioEmMemoria();
  const { logger } = criarLoggerFalso();
  return {
    metricas,
    repositorio,
    email: new NotificadorEmail(repositorio, logger, registro),
    interno: new NotificadorInterno(repositorio, logger, registro),
  };
}

function entregas(
  metricas: ReturnType<typeof criarMetricas>,
  canal: string,
  resultado: string,
): Promise<number | undefined> {
  return valorMetrica(metricas, METRICA_NOTIFICACOES_ENTREGAS, { canal, resultado });
}

describe('métrica de entregas de notificações', () => {
  it('cria as 6 séries zeradas na subida', async () => {
    const { metricas } = montar();

    const texto = await metricas.registro.metrics();

    for (const canal of ['EMAIL', 'INTERNA']) {
      for (const resultado of ['entregue', 'repetida', 'falha']) {
        expect(texto).toContain(`canal="${canal}",resultado="${resultado}"`);
        expect(await entregas(metricas, canal, resultado)).toBe(0);
      }
    }
  });

  it('PROJETO_CRIADO com 3 destinatários soma 3 entregues em cada canal', async () => {
    const { metricas, email, interno } = montar();

    await email.atualizar(mensagem(EVENTO));
    await interno.atualizar(mensagem(EVENTO));

    expect(await entregas(metricas, 'EMAIL', 'entregue')).toBe(3);
    expect(await entregas(metricas, 'INTERNA', 'entregue')).toBe(3);
    expect(await entregas(metricas, 'EMAIL', 'repetida')).toBe(0);
  });

  it('a reentrega soma em repetida sem aumentar entregue', async () => {
    const { metricas, email, interno } = montar();
    await email.atualizar(mensagem(EVENTO));
    await interno.atualizar(mensagem(EVENTO));

    await email.atualizar(mensagem(EVENTO, true));
    await interno.atualizar(mensagem(EVENTO, true));

    expect(await entregas(metricas, 'EMAIL', 'repetida')).toBe(3);
    expect(await entregas(metricas, 'INTERNA', 'repetida')).toBe(3);
    expect(await entregas(metricas, 'EMAIL', 'entregue')).toBe(3);
  });

  it('a falha do banco soma a quantidade de avisos da mensagem em falha e propaga o erro', async () => {
    const { metricas, repositorio, email, interno } = montar();
    repositorio.falharNoCanal = 'EMAIL';
    repositorio.falhasRestantes = 1;

    await expect(email.atualizar(mensagem(EVENTO))).rejects.toThrow();
    await interno.atualizar(mensagem(EVENTO));

    expect(await entregas(metricas, 'EMAIL', 'falha')).toBe(3);
    expect(await entregas(metricas, 'EMAIL', 'entregue')).toBe(0);
    expect(await entregas(metricas, 'INTERNA', 'entregue')).toBe(3);
    expect(await entregas(metricas, 'INTERNA', 'falha')).toBe(0);
  });
});
