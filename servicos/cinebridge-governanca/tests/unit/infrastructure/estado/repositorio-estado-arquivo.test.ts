import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ESTADO_INICIAL } from '../../../../src/domain/estado-governanca.js';
import {
  ErroEstado,
  RepositorioEstadoArquivo,
} from '../../../../src/infrastructure/estado/repositorio-estado-arquivo.js';

let diretorio: string;

beforeEach(async () => {
  diretorio = await mkdtemp(join(tmpdir(), 'cinebridge-governanca-estado-'));
});

afterEach(async () => {
  await rm(diretorio, { recursive: true, force: true });
});

describe('RepositorioEstadoArquivo', () => {
  it('sem arquivo devolve undefined', async () => {
    await expect(new RepositorioEstadoArquivo(diretorio).carregar()).resolves.toBeUndefined();
  });

  it('salva de forma atômica (cria a pasta) e carrega de volta', async () => {
    const pasta = join(diretorio, 'dados');
    const repositorio = new RepositorioEstadoArquivo(pasta);
    const estado = {
      ...ESTADO_INICIAL,
      revisao: 2,
      estrategiaPrincipal: 'regras-orcamento',
      ultimaAcao: { 'latencia-recomendador': '2026-12-06T12:00:00.000Z' },
    };
    await repositorio.salvar(estado);
    await repositorio.salvar({ ...estado, revisao: 3 });
    await expect(repositorio.carregar()).resolves.toEqual({ ...estado, revisao: 3 });
    expect(await readdir(pasta)).toEqual(['estado.json']);
    expect(repositorio.caminho).toBe(join(pasta, 'estado.json'));
  });

  it('recusa JSON inválido e formato inesperado', async () => {
    const repositorio = new RepositorioEstadoArquivo(diretorio);
    await writeFile(repositorio.caminho, '{', 'utf8');
    await expect(repositorio.carregar()).rejects.toBeInstanceOf(ErroEstado);
    await writeFile(repositorio.caminho, JSON.stringify({ revisao: -1 }), 'utf8');
    await expect(repositorio.carregar()).rejects.toThrow('fora do formato');
  });

  it('propaga outros erros de leitura', async () => {
    const repositorio = new RepositorioEstadoArquivo(diretorio);
    await mkdir(repositorio.caminho);
    await expect(repositorio.carregar()).rejects.toThrow();
  });

  it('apaga o temporário se a troca falhar', async () => {
    const repositorio = new RepositorioEstadoArquivo(diretorio);
    await mkdir(repositorio.caminho);
    await writeFile(join(repositorio.caminho, 'ocupado'), 'x', 'utf8');
    await expect(repositorio.salvar(ESTADO_INICIAL)).rejects.toThrow();
    expect(await readdir(diretorio)).toEqual(['estado.json']);
    await rm(repositorio.caminho, { recursive: true });
    await repositorio.salvar(ESTADO_INICIAL);
    expect(JSON.parse(await readFile(repositorio.caminho, 'utf8'))).toEqual(ESTADO_INICIAL);
  });
});
