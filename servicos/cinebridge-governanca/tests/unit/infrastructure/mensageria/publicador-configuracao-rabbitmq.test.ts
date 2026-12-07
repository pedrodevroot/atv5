import Value from 'typebox/value';
import { describe, expect, it } from 'vitest';
import { EsquemaConfiguracaoAlterada } from '../../../../src/contratos/configuracao-dinamica.js';
import { PublicadorConfiguracaoRabbitMQ } from '../../../../src/infrastructure/mensageria/publicador-configuracao-rabbitmq.js';

const CONFIGURACAO = {
  revisao: 3,
  estrategiaPrincipal: 'regras-orcamento',
  cache: { ttlMs: 120_000, maximo: 500 },
  rastreamento: { amostragem: 1 },
  regra: 'latencia-recomendador',
  motivo: 'Latência acima de 2 s',
};

describe('PublicadorConfiguracaoRabbitMQ', () => {
  it('publica o envelope CONFIGURACAO_ALTERADA na exchange da governança', async () => {
    const chamadas: unknown[][] = [];
    const publicador = new PublicadorConfiguracaoRabbitMQ(
      {
        publicarNaExchange: async (...argumentos: unknown[]) => {
          chamadas.push(argumentos);
        },
      },
      () => new Date('2026-12-06T12:00:00.000Z'),
    );
    await publicador.publicar(CONFIGURACAO);

    const [exchange, chave, envelope, propriedades] = chamadas[0] ?? [];
    expect(exchange).toBe('cinebridge.governanca');
    expect(chave).toBe('configuracao.cinebridge-api');
    expect(envelope).toMatchObject({
      tipo: 'CONFIGURACAO_ALTERADA',
      versao: 1,
      origem: 'cinebridge-governanca',
      ocorridoEm: '2026-12-06T12:00:00.000Z',
      dados: CONFIGURACAO,
    });
    expect(Value.Check(EsquemaConfiguracaoAlterada, envelope)).toBe(true);
    expect(propriedades).toEqual({
      messageId: (envelope as { id: string }).id,
      type: 'CONFIGURACAO_ALTERADA',
    });
  });

  it('usa o relógio do sistema por padrão', async () => {
    let envelope: unknown;
    await new PublicadorConfiguracaoRabbitMQ({
      publicarNaExchange: async (_exchange, _chave, corpo) => {
        envelope = corpo;
      },
    }).publicar(CONFIGURACAO);
    expect(Value.Check(EsquemaConfiguracaoAlterada, envelope)).toBe(true);
  });
});
