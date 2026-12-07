import type { Stats } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  ContainerRede,
  EstatisticasContainer,
  FonteRecursos,
  VolumeDados,
} from '../../application/ports/fonte-recursos.js';

export const TAMANHO_BLOCO_STAT = 512;

export type MedirVolume = (caminho: string) => Promise<number | undefined>;

function inexistente(erro: unknown): boolean {
  return (erro as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

export async function bytesAlocados(caminho: string): Promise<number | undefined> {
  let informacoes: Stats;
  try {
    informacoes = await lstat(caminho);
  } catch (erro) {
    if (inexistente(erro)) {
      return undefined;
    }
    throw erro;
  }
  const proprios = informacoes.blocks * TAMANHO_BLOCO_STAT;
  if (!informacoes.isDirectory()) {
    return proprios;
  }
  const filhos = await Promise.all(
    (await readdir(caminho)).map((entrada) => bytesAlocados(join(caminho, entrada))),
  );
  return filhos.reduce<number>((total, bytes) => total + (bytes ?? 0), proprios);
}

export class FonteRecursosVolumesMontados implements FonteRecursos {
  constructor(
    private readonly fonte: FonteRecursos,
    private readonly diretorio: string,
    private readonly medir: MedirVolume = bytesAlocados,
  ) {}

  listarContainers(rede: string): Promise<ContainerRede[]> {
    return this.fonte.listarContainers(rede);
  }

  estatisticas(id: string): Promise<EstatisticasContainer> {
    return this.fonte.estatisticas(id);
  }

  async volumes(): Promise<VolumeDados[]> {
    const volumes = await this.fonte.volumes();
    return Promise.all(
      volumes.map(async (volume) => {
        const alocados = await this.medir(join(this.diretorio, volume.nome));
        return alocados === undefined ? volume : { nome: volume.nome, tamanhoBytes: alocados };
      }),
    );
  }
}
