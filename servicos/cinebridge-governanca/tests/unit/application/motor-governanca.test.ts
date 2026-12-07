import { describe, expect, it } from 'vitest';
import { MotorGovernanca, retratoConfiguracao } from '../../../src/application/motor-governanca.js';
import { ESTADO_INICIAL } from '../../../src/domain/estado-governanca.js';
import { PARAMETROS_TESTE, criarDubles } from './apoio-motor.js';

const MIB = 1_048_576;

function montar() {
  const dubles = criarDubles();
  const motor = new MotorGovernanca(dubles.dependencias, PARAMETROS_TESTE);
  return { dubles, motor };
}

function latenciaAlta(dubles: ReturnType<typeof criarDubles>): void {
  dubles.consulta.definir('min_over_time((sum(rate(cinebridge_recomendacao', 2.31);
  dubles.consulta.definir('count_over_time((sum(rate(cinebridge_recomendacao', 20);
}

describe('retratoConfiguracao', () => {
  it('monta o retrato completo e limita o motivo a 500 caracteres', () => {
    expect(retratoConfiguracao(ESTADO_INICIAL, 'r', 'x'.repeat(600))).toEqual({
      revisao: 0,
      estrategiaPrincipal: null,
      cache: { ttlMs: 60_000, maximo: 500 },
      rastreamento: { amostragem: 1 },
      regra: 'r',
      motivo: 'x'.repeat(500),
    });
  });
});

describe('MotorGovernanca: carregar e subir', () => {
  it('sem estado salvo começa do estado inicial e não publica', async () => {
    const { dubles, motor } = montar();
    await motor.carregar();
    await motor.publicarNaSubida();
    expect(motor.estado).toEqual(ESTADO_INICIAL);
    expect(dubles.medidores.revisao).toBe(0);
    expect(dubles.publicadas).toHaveLength(0);
    expect(dubles.razoes).toHaveLength(0);
  });

  it('com estado salvo aplica a amostragem própria e publica uma vez na subida', async () => {
    const { dubles, motor } = montar();
    dubles.controle.estadoSalvo = {
      ...ESTADO_INICIAL,
      revisao: 3,
      rastreamento: { amostragem: 0.5 },
    };
    await motor.carregar();
    await motor.publicarNaSubida();
    expect(dubles.medidores.revisao).toBe(3);
    expect(dubles.razoes).toEqual([0.5]);
    expect(dubles.publicadas).toEqual([
      expect.objectContaining({ revisao: 3, regra: 'republicacao' }),
    ]);
  });

  it('falha na publicação da subida só registra aviso', async () => {
    const { dubles, motor } = montar();
    dubles.controle.estadoSalvo = { ...ESTADO_INICIAL, revisao: 1 };
    dubles.controle.falharPublicacao = true;
    await motor.carregar();
    await motor.publicarNaSubida();
    expect(dubles.registros.some((registro) => registro.nivel === 'warn')).toBe(true);
  });

  it('estado ilegível vira erro no log e usa os valores iniciais', async () => {
    const { dubles, motor } = montar();
    dubles.controle.estadoSalvo = new Error('JSON inválido');
    await motor.carregar();
    expect(motor.estado).toEqual(ESTADO_INICIAL);
    expect(dubles.registros.some((registro) => registro.nivel === 'error')).toBe(true);
  });

  it('adota réplicas ativas e cria a série zerada dos demais serviços', async () => {
    const { dubles, motor } = montar();
    dubles.orquestrador.replicas = [
      { id: '1', nome: 'cinebridge-api-replica-1', servico: 'cinebridge-api', ativa: true },
      { id: '2', nome: 'cinebridge-api-replica-2', servico: 'cinebridge-api', ativa: false },
    ];
    await motor.adotarReplicas();
    expect(Object.fromEntries(dubles.medidores.replicas)).toEqual({
      'cinebridge-api': 1,
      'cinebridge-projetos': 0,
    });
  });

  it('adoção sem Docker zera as séries e avisa', async () => {
    const { dubles, motor } = montar();
    dubles.orquestrador.falharListagem = true;
    await motor.adotarReplicas();
    expect(dubles.medidores.replicas.get('cinebridge-api')).toBe(0);
    expect(dubles.registros.some((registro) => registro.nivel === 'warn')).toBe(true);
  });

  it('encerra todas as réplicas', async () => {
    const { dubles, motor } = montar();
    dubles.orquestrador.replicas = [
      { id: '1', nome: 'cinebridge-api-replica-1', servico: 'cinebridge-api', ativa: true },
    ];
    await motor.encerrarReplicas();
    expect(dubles.orquestrador.replicas).toHaveLength(0);
    expect(dubles.medidores.replicas.get('cinebridge-api')).toBe(0);
    await motor.encerrarReplicas();
  });
});

describe('MotorGovernanca: ciclo sem dados', () => {
  it('conta sem_dados em todas as regras e não age', async () => {
    const { dubles, motor } = montar();
    await motor.executarCiclo();
    expect(dubles.medidores.avaliacoes).toEqual([
      'latencia-recomendador:sem_dados',
      'cache-recomendacoes:sem_dados',
      'escala-horizontal:sem_dados',
      'escala-horizontal:sem_dados',
      'volume-dados:sem_dados',
      'volume-dados:sem_dados',
    ]);
    expect(dubles.publicadas).toHaveLength(0);
    expect(dubles.entradas).toHaveLength(0);
  });

  it('isola a falha de uma regra das demais', async () => {
    const { dubles, motor } = montar();
    dubles.consulta.definir('min_over_time((sum(rate', new Error('Prometheus fora'));
    dubles.orquestrador.falharListagem = true;
    await motor.executarCiclo();
    expect(dubles.medidores.avaliacoes).toEqual([
      'latencia-recomendador:erro',
      'cache-recomendacoes:sem_dados',
      'escala-horizontal:erro',
      'volume-dados:sem_dados',
      'volume-dados:sem_dados',
    ]);
  });
});

describe('MotorGovernanca: regra 1', () => {
  it('publica, grava estado e auditoria uma vez e não repete', async () => {
    const { dubles, motor } = montar();
    latenciaAlta(dubles);
    await motor.executarCiclo();

    expect(dubles.publicadas).toEqual([
      {
        revisao: 1,
        estrategiaPrincipal: 'regras-orcamento',
        cache: { ttlMs: 60_000, maximo: 500 },
        rastreamento: { amostragem: 1 },
        regra: 'latencia-recomendador',
        motivo: expect.stringContaining('acima de 2 s') as string,
      },
    ]);
    expect(dubles.salvos.at(-1)).toMatchObject({
      revisao: 1,
      estrategiaPrincipal: 'regras-orcamento',
      ultimaAcao: { 'latencia-recomendador': '2026-12-06T12:00:00.000Z' },
    });
    expect(dubles.entradas).toEqual([
      expect.objectContaining({
        timestamp: '2026-12-06T12:00:00.000Z',
        regra: 'latencia-recomendador',
        acao: 'alternar-estrategia',
        medicao: { valor: 2.31, limite: 2, janela: '5m', amostras: 20 },
        antes: { estrategiaPrincipal: null },
        depois: { estrategiaPrincipal: 'regras-orcamento' },
        revisao: 1,
        traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
      }),
    ]);
    expect(dubles.medidores.acoes).toEqual(['latencia-recomendador:alternar-estrategia']);
    expect(dubles.medidores.avaliacoes).toContain('latencia-recomendador:acionada');
    expect(dubles.medidores.revisao).toBe(1);
    expect(dubles.spans).toEqual([
      {
        nome: 'governanca latencia-recomendador',
        atributos: expect.objectContaining({
          'cinebridge.governanca.regra': 'latencia-recomendador',
          'cinebridge.governanca.acao': 'alternar-estrategia',
          'cinebridge.governanca.medicao.valor': 2.31,
        }) as object,
      },
    ]);
    const auditoria = dubles.registros.find(
      (registro) => (registro.dados as { auditoria?: boolean }).auditoria === true,
    );
    expect(auditoria).toMatchObject({
      nivel: 'info',
      mensagem: 'Auditoria: estratégia principal alterada para regras-orcamento',
      dados: { regra: 'latencia-recomendador', acao: 'alternar-estrategia', revisao: 1 },
    });

    await motor.executarCiclo();
    expect(dubles.publicadas).toHaveLength(1);
  });

  it('sem traceId válido a auditoria omite o campo', async () => {
    const { dubles } = montar();
    const motor = new MotorGovernanca(
      {
        ...dubles.dependencias,
        rastreador: { executar: (_nome, _atributos, acao) => acao(undefined) },
      },
      PARAMETROS_TESTE,
    );
    latenciaAlta(dubles);
    await motor.executarCiclo();
    expect(dubles.entradas[0]).not.toHaveProperty('traceId');
  });

  it('falha na publicação não grava estado nem auditoria e tenta de novo no próximo ciclo', async () => {
    const { dubles, motor } = montar();
    latenciaAlta(dubles);
    dubles.controle.falharPublicacao = true;
    await motor.executarCiclo();
    expect(dubles.salvos).toHaveLength(0);
    expect(dubles.entradas).toHaveLength(0);
    expect(motor.estado.revisao).toBe(0);
    expect(dubles.medidores.avaliacoes).toContain('latencia-recomendador:erro');

    dubles.controle.falharPublicacao = false;
    await motor.executarCiclo();
    expect(dubles.publicadas).toEqual([expect.objectContaining({ revisao: 1 })]);
    expect(dubles.entradas).toHaveLength(1);
  });
});

describe('MotorGovernanca: valores iniciais e republicação', () => {
  it('enquanto não há revisão usa o cache e a amostragem informados pelo api', async () => {
    const { dubles, motor } = montar();
    dubles.consulta.definir('max(cinebridge_configuracao_cache_ttl_segundos)', 30);
    dubles.consulta.definir('max(cinebridge_configuracao_cache_maximo)', 250);
    dubles.consulta.definir('min(cinebridge_configuracao_amostragem_rastreamento)', 0.8);
    latenciaAlta(dubles);
    await motor.executarCiclo();
    expect(dubles.publicadas[0]).toMatchObject({
      cache: { ttlMs: 30_000, maximo: 250 },
      rastreamento: { amostragem: 0.8 },
    });
  });

  it('ignora valores do api fora dos limites do contrato', async () => {
    const { dubles, motor } = montar();
    dubles.consulta.definir('max(cinebridge_configuracao_cache_ttl_segundos)', 0.1);
    dubles.consulta.definir('max(cinebridge_configuracao_cache_maximo)', 0);
    dubles.consulta.definir('min(cinebridge_configuracao_amostragem_rastreamento)', 2);
    await motor.executarCiclo();
    expect(motor.estado).toMatchObject(ESTADO_INICIAL);
  });

  it('falha ao ler o api só avisa', async () => {
    const { dubles, motor } = montar();
    dubles.consulta.definir('max(cinebridge_configuracao_cache_ttl_segundos)', new Error('x'));
    await motor.executarCiclo();
    expect(
      dubles.registros.some((registro) => registro.mensagem.includes('configuração atual')),
    ).toBe(true);
  });

  it('republica o retrato quando min(revisao) do api está atrasado, sem nova revisão nem auditoria', async () => {
    const { dubles, motor } = montar();
    dubles.controle.estadoSalvo = { ...ESTADO_INICIAL, revisao: 4 };
    await motor.carregar();
    dubles.consulta.definir('min(cinebridge_configuracao_revisao)', 3);
    await motor.executarCiclo();
    expect(dubles.publicadas).toEqual([
      expect.objectContaining({ revisao: 4, regra: 'republicacao' }),
    ]);
    expect(dubles.entradas).toHaveLength(0);
    expect(dubles.salvos).toHaveLength(0);

    dubles.consulta.definir('min(cinebridge_configuracao_revisao)', 4);
    await motor.executarCiclo();
    expect(dubles.publicadas).toHaveLength(1);
  });

  it('não republica sem dado do api e avisa se a republicação falhar', async () => {
    const { dubles, motor } = montar();
    dubles.controle.estadoSalvo = { ...ESTADO_INICIAL, revisao: 2 };
    await motor.carregar();
    await motor.executarCiclo();
    expect(dubles.publicadas).toHaveLength(0);

    dubles.consulta.definir('min(cinebridge_configuracao_revisao)', 0);
    dubles.controle.falharPublicacao = true;
    await motor.executarCiclo();
    expect(dubles.registros.some((registro) => registro.mensagem.includes('republicar'))).toBe(
      true,
    );
  });
});

describe('MotorGovernanca: regra 2', () => {
  it('dobra o TTL publicando o retrato com a revisão seguinte', async () => {
    const { dubles, motor } = montar();
    dubles.consulta.definir('sum(increase(cinebridge_cache_recomendacoes_consultas_total{', 2);
    dubles.consulta.definir('sum(increase(cinebridge_cache_recomendacoes_consultas_total[', 40);
    await motor.executarCiclo();
    expect(dubles.publicadas).toEqual([
      expect.objectContaining({ revisao: 1, cache: { ttlMs: 120_000, maximo: 500 } }),
    ]);
    expect(dubles.entradas[0]).toMatchObject({ acao: 'aumentar-ttl-cache' });
  });

  it('registra no log quando já está nos tetos', async () => {
    const { dubles, motor } = montar();
    dubles.controle.estadoSalvo = {
      ...ESTADO_INICIAL,
      revisao: 1,
      cache: { ttlMs: 600_000, maximo: 5_000 },
    };
    await motor.carregar();
    dubles.consulta.definir('min(cinebridge_configuracao_revisao)', 1);
    dubles.consulta.definir('sum(increase(cinebridge_cache_recomendacoes_consultas_total{', 0);
    dubles.consulta.definir('sum(increase(cinebridge_cache_recomendacoes_consultas_total[', 40);
    await motor.executarCiclo();
    expect(
      dubles.registros.some(
        (registro) => registro.nivel === 'info' && registro.mensagem.includes('tetos'),
      ),
    ).toBe(true);
  });
});

describe('MotorGovernanca: regra 3', () => {
  function cpu(dubles: ReturnType<typeof criarDubles>, minimo: number, maximo: number): void {
    const por = (valor: number) => [{ rotulos: { servico: 'cinebridge-projetos' }, valor }];
    dubles.consulta.definir('min_over_time((avg by (servico)', por(minimo));
    dubles.consulta.definir('max_over_time((avg by (servico)', por(maximo));
    dubles.consulta.definir('count_over_time((avg by (servico)', [
      { rotulos: { servico: 'cinebridge-projetos' }, valor: 20 },
      { rotulos: {}, valor: 1 },
    ]);
  }

  it('cria uma réplica sem publicar configuração e audita o nome', async () => {
    const { dubles, motor } = montar();
    cpu(dubles, 85, 95);
    await motor.executarCiclo();
    expect(dubles.orquestrador.criadas).toEqual(['cinebridge-projetos-replica-1']);
    expect(dubles.publicadas).toHaveLength(0);
    expect(dubles.entradas[0]).toMatchObject({
      regra: 'escala-horizontal',
      acao: 'criar-replica',
      revisao: 0,
      depois: {
        servico: 'cinebridge-projetos',
        replicas: 1,
        replica: 'cinebridge-projetos-replica-1',
      },
    });
    expect(dubles.salvos.at(-1)?.ultimaAcao).toHaveProperty(
      'escala-horizontal:cinebridge-projetos',
    );
    expect(dubles.medidores.replicas.get('cinebridge-projetos')).toBe(1);

    await motor.executarCiclo();
    expect(dubles.orquestrador.criadas).toHaveLength(1);
  });

  it('remove as réplicas com CPU baixa', async () => {
    const { dubles, motor } = montar();
    dubles.orquestrador.replicas = [
      {
        id: '1',
        nome: 'cinebridge-projetos-replica-1',
        servico: 'cinebridge-projetos',
        ativa: true,
      },
    ];
    cpu(dubles, 2, 5);
    await motor.executarCiclo();
    expect(dubles.orquestrador.replicas).toHaveLength(0);
    expect(dubles.entradas[0]).toMatchObject({
      acao: 'remover-replicas',
      depois: { replicas: 0, removidas: ['cinebridge-projetos-replica-1'] },
    });
    expect(dubles.medidores.replicas.get('cinebridge-projetos')).toBe(0);
  });

  it('falha ao criar conta erro só no serviço afetado', async () => {
    const { dubles, motor } = montar();
    dubles.orquestrador.falharCriacao = true;
    cpu(dubles, 85, 95);
    await motor.executarCiclo();
    expect(dubles.medidores.avaliacoes.filter((item) => item.startsWith('escala'))).toEqual([
      'escala-horizontal:sem_dados',
      'escala-horizontal:erro',
    ]);
    expect(dubles.entradas).toHaveLength(0);
  });
});

describe('MotorGovernanca: regra 4', () => {
  it('pede a rotação ao Loki e reduz a amostragem dos traces', async () => {
    const { dubles, motor } = montar();
    dubles.consulta.definir(
      'delta(cinebridge_volume_dados_bytes{volume="cinebridge-loki-dados"}',
      300 * MIB,
    );
    dubles.consulta.definir(
      'delta(cinebridge_volume_dados_bytes{volume="cinebridge-jaeger-dados"}',
      300 * MIB,
    );
    await motor.executarCiclo();

    expect(dubles.exclusoes).toEqual([
      {
        seletor: '{servico=~".+"}',
        inicio: new Date('2026-11-29T12:00:00.000Z'),
        fim: new Date('2026-12-05T12:00:00.000Z'),
      },
    ]);
    expect(dubles.publicadas).toEqual([
      expect.objectContaining({ revisao: 1, rastreamento: { amostragem: 0.5 } }),
    ]);
    expect(dubles.razoes).toEqual([0.5]);
    expect(dubles.entradas.map((entrada) => entrada.acao)).toEqual([
      'rotacionar-logs',
      'reduzir-amostragem-traces',
    ]);
    expect(dubles.salvos.at(-1)?.ultimaAcao).toEqual({
      'volume-dados:logs': '2026-12-06T12:00:00.000Z',
      'volume-dados:traces': '2026-12-06T12:00:00.000Z',
    });
  });
});
