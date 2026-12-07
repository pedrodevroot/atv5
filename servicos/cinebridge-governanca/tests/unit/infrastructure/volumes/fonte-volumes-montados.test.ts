import { lstat, mkdir, mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  ContainerRede,
  EstatisticasContainer,
  FonteRecursos,
  VolumeDados,
} from '../../../../src/application/ports/fonte-recursos.js';
import {
  FonteRecursosVolumesMontados,
  TAMANHO_BLOCO_STAT,
  bytesAlocados,
} from '../../../../src/infrastructure/volumes/fonte-volumes-montados.js';

let pasta: string;

beforeEach(async () => {
  pasta = await mkdtemp(join(tmpdir(), 'cinebridge-governanca-volumes-'));
});

afterEach(async () => {
  await rm(pasta, { recursive: true, force: true });
});

async function alocado(caminho: string): Promise<number> {
  return (await lstat(caminho)).blocks * TAMANHO_BLOCO_STAT;
}

class FonteFalsa implements FonteRecursos {
  readonly chamadas: string[] = [];

  constructor(private readonly lista: VolumeDados[]) {}

  async listarContainers(rede: string): Promise<ContainerRede[]> {
    this.chamadas.push(`containers:${rede}`);
    return [{ id: 'c1', nome: 'cinebridge-api', rotulos: {} }];
  }

  async estatisticas(id: string): Promise<EstatisticasContainer> {
    this.chamadas.push(`estatisticas:${id}`);
    return {
      cpuTotal: 1,
      cpuSistema: 2,
      cpusOnline: 1,
      memoriaUso: 3,
      memoriaInativa: 0,
    };
  }

  async volumes(): Promise<VolumeDados[]> {
    return this.lista;
  }
}

describe('bytesAlocados', () => {
  it('soma os blocos ocupados da pasta, das subpastas e dos arquivos', async () => {
    const volume = join(pasta, 'cinebridge-jaeger-dados');
    await mkdir(join(volume, 'key'), { recursive: true });
    await writeFile(join(volume, 'key', '000001.sst'), Buffer.alloc(10_000, 1));
    await writeFile(join(volume, 'MANIFEST'), 'manifesto');
    const esperado =
      (await alocado(volume)) +
      (await alocado(join(volume, 'key'))) +
      (await alocado(join(volume, 'key', '000001.sst'))) +
      (await alocado(join(volume, 'MANIFEST')));
    await expect(bytesAlocados(volume)).resolves.toBe(esperado);
    await expect(bytesAlocados(join(volume, 'MANIFEST'))).resolves.toBe(
      await alocado(join(volume, 'MANIFEST')),
    );
  });

  it('devolve undefined quando o caminho não existe', async () => {
    await expect(bytesAlocados(join(pasta, 'nao-montado'))).resolves.toBeUndefined();
  });

  it('propaga erros que não são de caminho inexistente', async () => {
    await expect(bytesAlocados(`${pasta}\u0000invalido`)).rejects.toThrow();
  });

  it.runIf(process.platform === 'linux')(
    'não conta o tamanho aparente de arquivo esparso pré-alocado (vlog do Badger)',
    async () => {
      const arquivo = join(pasta, '000001.vlog');
      await writeFile(arquivo, '');
      await truncate(arquivo, 2 * 1024 * 1024 * 1024);
      expect((await lstat(arquivo)).size).toBe(2 * 1024 * 1024 * 1024);
      expect(await bytesAlocados(arquivo)).toBeLessThan(1024 * 1024);
    },
  );
});

describe('FonteRecursosVolumesMontados', () => {
  it('troca o tamanho do /system/df pelos bytes ocupados dos volumes montados', async () => {
    const fonte = new FonteFalsa([
      { nome: 'cinebridge-jaeger-dados', tamanhoBytes: 2_282_749_998 },
      { nome: 'cinebridge-loki-dados', tamanhoBytes: 1_000 },
      { nome: 'cinebridge-pgdata', tamanhoBytes: 500 },
    ]);
    const medidos: string[] = [];
    const montados = new FonteRecursosVolumesMontados(fonte, '/volumes', async (caminho) => {
      medidos.push(caminho);
      if (caminho.endsWith('cinebridge-jaeger-dados')) {
        return 40_960;
      }
      return caminho.endsWith('cinebridge-loki-dados') ? 4_096 : undefined;
    });
    await expect(montados.volumes()).resolves.toEqual([
      { nome: 'cinebridge-jaeger-dados', tamanhoBytes: 40_960 },
      { nome: 'cinebridge-loki-dados', tamanhoBytes: 4_096 },
      { nome: 'cinebridge-pgdata', tamanhoBytes: 500 },
    ]);
    expect(medidos).toEqual([
      join('/volumes', 'cinebridge-jaeger-dados'),
      join('/volumes', 'cinebridge-loki-dados'),
      join('/volumes', 'cinebridge-pgdata'),
    ]);
  });

  it('mede de verdade na pasta configurada e repassa containers e estatísticas', async () => {
    await mkdir(join(pasta, 'cinebridge-loki-dados'));
    await writeFile(join(pasta, 'cinebridge-loki-dados', 'chunk'), Buffer.alloc(5_000, 1));
    const fonte = new FonteFalsa([
      { nome: 'cinebridge-loki-dados', tamanhoBytes: 1 },
      { nome: 'cinebridge-pgdata', tamanhoBytes: 7 },
    ]);
    const montados = new FonteRecursosVolumesMontados(fonte, pasta);
    const volumes = await montados.volumes();
    expect(volumes[0]).toEqual({
      nome: 'cinebridge-loki-dados',
      tamanhoBytes: await bytesAlocados(join(pasta, 'cinebridge-loki-dados')),
    });
    expect(volumes[1]).toEqual({ nome: 'cinebridge-pgdata', tamanhoBytes: 7 });
    await expect(montados.listarContainers('cinebridge-net')).resolves.toHaveLength(1);
    await expect(montados.estatisticas('c1')).resolves.toMatchObject({ cpuTotal: 1 });
    expect(fonte.chamadas).toEqual(['containers:cinebridge-net', 'estatisticas:c1']);
  });
});
