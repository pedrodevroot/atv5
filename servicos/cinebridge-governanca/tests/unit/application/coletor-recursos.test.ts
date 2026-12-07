import { describe, expect, it } from 'vitest';
import {
  ColetorRecursos,
  memoriaUsada,
  percentualCpu,
  servicoDoContainer,
} from '../../../src/application/coletor-recursos.js';
import type {
  ContainerRede,
  EstatisticasContainer,
  FonteRecursos,
  MedidoresRecursos,
  VolumeDados,
} from '../../../src/application/ports/fonte-recursos.js';
import { criarLoggerTeste } from './apoio-motor.js';

class FonteFalsa implements FonteRecursos {
  containers: ContainerRede[] = [];
  estatisticasPorId = new Map<string, EstatisticasContainer | Error>();
  listaVolumes: VolumeDados[] = [];

  async listarContainers(): Promise<ContainerRede[]> {
    return this.containers;
  }

  async estatisticas(id: string): Promise<EstatisticasContainer> {
    const valor = this.estatisticasPorId.get(id);
    if (valor === undefined || valor instanceof Error) {
      throw valor ?? new Error('sem estatísticas');
    }
    return valor;
  }

  async volumes(): Promise<VolumeDados[]> {
    return this.listaVolumes;
  }
}

class MedidoresFalsos implements MedidoresRecursos {
  readonly cpu = new Map<string, number>();
  readonly memoria = new Map<string, number>();
  readonly volumes = new Map<string, number>();

  definirCpu(container: string, servico: string, percentual: number): void {
    this.cpu.set(`${container}|${servico}`, percentual);
  }
  definirMemoria(container: string, servico: string, bytes: number): void {
    this.memoria.set(`${container}|${servico}`, bytes);
  }
  removerContainer(container: string, servico: string): void {
    this.cpu.delete(`${container}|${servico}`);
    this.memoria.delete(`${container}|${servico}`);
  }
  definirVolume(volume: string, bytes: number): void {
    this.volumes.set(volume, bytes);
  }
  removerVolume(volume: string): void {
    this.volumes.delete(volume);
  }
}

function estatisticas(parcial: Partial<EstatisticasContainer>): EstatisticasContainer {
  return {
    cpuTotal: undefined,
    cpuSistema: undefined,
    cpusOnline: undefined,
    memoriaUso: undefined,
    memoriaInativa: undefined,
    ...parcial,
  };
}

const API: ContainerRede = {
  id: 'a1',
  nome: 'cinebridge-api',
  rotulos: { 'com.docker.compose.service': 'cinebridge-api' },
};

function montar() {
  const fonte = new FonteFalsa();
  const medidores = new MedidoresFalsos();
  const { logger, registros } = criarLoggerTeste();
  const coletor = new ColetorRecursos(fonte, medidores, 'cinebridge-net', logger);
  return { fonte, medidores, coletor, registros };
}

describe('funções do coletor', () => {
  it('identifica o serviço pela réplica, pelo Compose ou pelo nome', () => {
    expect(servicoDoContainer(API)).toBe('cinebridge-api');
    expect(
      servicoDoContainer({
        id: 'r',
        nome: 'cinebridge-api-replica-1',
        rotulos: { 'cinebridge.servico': 'cinebridge-api' },
      }),
    ).toBe('cinebridge-api');
    expect(servicoDoContainer({ id: 'x', nome: 'avulso', rotulos: {} })).toBe('avulso');
  });

  it('calcula a CPU como o docker stats (100 = um núcleo)', () => {
    expect(
      percentualCpu({ total: 1_000, sistema: 10_000 }, { total: 3_000, sistema: 20_000 }, 4),
    ).toBe(80);
    expect(percentualCpu({ total: 1, sistema: 10 }, { total: 2, sistema: 10 }, 4)).toBeUndefined();
    expect(percentualCpu({ total: 5, sistema: 10 }, { total: 2, sistema: 20 }, 4)).toBeUndefined();
  });

  it('desconta inactive_file da memória (cgroup v1 e v2)', () => {
    expect(memoriaUsada(estatisticas({ memoriaUso: 1_000, memoriaInativa: 300 }))).toBe(700);
    expect(memoriaUsada(estatisticas({ memoriaUso: 1_000 }))).toBe(1_000);
    expect(memoriaUsada(estatisticas({ memoriaUso: 100, memoriaInativa: 300 }))).toBe(0);
    expect(memoriaUsada(estatisticas({}))).toBeUndefined();
  });
});

describe('ColetorRecursos.coletarContainers', () => {
  it('só publica CPU a partir da segunda amostra e mede a memória já na primeira', async () => {
    const { fonte, medidores, coletor } = montar();
    fonte.containers = [API];
    fonte.estatisticasPorId.set(
      'a1',
      estatisticas({ cpuTotal: 1_000, cpuSistema: 10_000, cpusOnline: 2, memoriaUso: 500 }),
    );

    await coletor.coletarContainers();
    expect(medidores.cpu.size).toBe(0);
    expect(medidores.memoria.get('cinebridge-api|cinebridge-api')).toBe(500);

    fonte.estatisticasPorId.set(
      'a1',
      estatisticas({ cpuTotal: 2_000, cpuSistema: 20_000, cpusOnline: 2, memoriaUso: 600 }),
    );
    await coletor.coletarContainers();
    expect(medidores.cpu.get('cinebridge-api|cinebridge-api')).toBe(20);
    expect(medidores.memoria.get('cinebridge-api|cinebridge-api')).toBe(600);
  });

  it('usa 1 núcleo quando o Docker não informa e ignora amostra sem CPU', async () => {
    const { fonte, medidores, coletor } = montar();
    fonte.containers = [API];
    fonte.estatisticasPorId.set('a1', estatisticas({ cpuTotal: 0, cpuSistema: 0 }));
    await coletor.coletarContainers();
    fonte.estatisticasPorId.set('a1', estatisticas({ cpuTotal: 50, cpuSistema: 100 }));
    await coletor.coletarContainers();
    expect(medidores.cpu.get('cinebridge-api|cinebridge-api')).toBe(50);

    fonte.estatisticasPorId.set('a1', estatisticas({}));
    await coletor.coletarContainers();
    expect(medidores.cpu.get('cinebridge-api|cinebridge-api')).toBe(50);
  });

  it('remove as séries do container que sumiu', async () => {
    const { fonte, medidores, coletor } = montar();
    fonte.containers = [API];
    fonte.estatisticasPorId.set('a1', estatisticas({ cpuTotal: 1, cpuSistema: 1, memoriaUso: 1 }));
    await coletor.coletarContainers();
    fonte.estatisticasPorId.set('a1', estatisticas({ cpuTotal: 2, cpuSistema: 3, memoriaUso: 1 }));
    await coletor.coletarContainers();
    expect(medidores.cpu.size).toBe(1);

    fonte.containers = [];
    await coletor.coletarContainers();
    expect(medidores.cpu.size).toBe(0);
    expect(medidores.memoria.size).toBe(0);
  });

  it('troca as séries quando o mesmo container muda de serviço', async () => {
    const { fonte, medidores, coletor } = montar();
    fonte.containers = [API];
    fonte.estatisticasPorId.set('a1', estatisticas({ memoriaUso: 10 }));
    await coletor.coletarContainers();
    fonte.containers = [{ ...API, rotulos: {} }];
    await coletor.coletarContainers();
    expect([...medidores.memoria.keys()]).toEqual(['cinebridge-api|cinebridge-api']);
    fonte.containers = [{ ...API, nome: 'outro', rotulos: {} }];
    await coletor.coletarContainers();
    expect([...medidores.memoria.keys()]).toEqual(['outro|outro']);
  });

  it('segue com os demais quando a leitura de um container falha', async () => {
    const { fonte, medidores, coletor, registros } = montar();
    fonte.containers = [API, { id: 'b2', nome: 'cinebridge-mq', rotulos: {} }];
    fonte.estatisticasPorId.set('a1', new Error('404'));
    fonte.estatisticasPorId.set('b2', estatisticas({ memoriaUso: 42 }));
    await coletor.coletarContainers();
    expect(medidores.memoria.get('cinebridge-mq|cinebridge-mq')).toBe(42);
    expect(registros.some((registro) => registro.nivel === 'warn')).toBe(true);
  });
});

describe('ColetorRecursos.coletarVolumes', () => {
  it('mede só os volumes cinebridge-* calculados e remove os que sumiram', async () => {
    const { fonte, medidores, coletor } = montar();
    fonte.listaVolumes = [
      { nome: 'cinebridge-loki-dados', tamanhoBytes: 1_000 },
      { nome: 'cinebridge-jaeger-dados', tamanhoBytes: 0 },
      { nome: 'outro-volume', tamanhoBytes: 10 },
      { nome: 'cinebridge-nao-calculado', tamanhoBytes: -1 },
    ];
    await coletor.coletarVolumes();
    expect(Object.fromEntries(medidores.volumes)).toEqual({
      'cinebridge-loki-dados': 1_000,
      'cinebridge-jaeger-dados': 0,
    });

    fonte.listaVolumes = [{ nome: 'cinebridge-loki-dados', tamanhoBytes: 2_000 }];
    await coletor.coletarVolumes();
    expect(Object.fromEntries(medidores.volumes)).toEqual({ 'cinebridge-loki-dados': 2_000 });
  });
});
