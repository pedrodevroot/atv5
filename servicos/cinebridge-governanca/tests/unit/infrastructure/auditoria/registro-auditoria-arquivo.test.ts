import { appendFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EntradaAuditoria } from '../../../../src/application/ports/registro-auditoria.js';
import { RegistroAuditoriaArquivo } from '../../../../src/infrastructure/auditoria/registro-auditoria-arquivo.js';

let diretorio: string;

beforeEach(async () => {
  diretorio = await mkdtemp(join(tmpdir(), 'cinebridge-governanca-auditoria-'));
});

afterEach(async () => {
  await rm(diretorio, { recursive: true, force: true });
});

function entrada(revisao: number): EntradaAuditoria {
  return {
    timestamp: '2026-12-06T12:00:00.000Z',
    regra: 'latencia-recomendador',
    acao: 'alternar-estrategia',
    motivo: 'teste',
    medicao: { valor: 2.31 },
    antes: { estrategiaPrincipal: null },
    depois: { estrategiaPrincipal: 'regras-orcamento' },
    revisao,
    traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
  };
}

describe('RegistroAuditoriaArquivo', () => {
  it('sem arquivo lista vazio', async () => {
    await expect(new RegistroAuditoriaArquivo(diretorio).listar(50)).resolves.toEqual([]);
  });

  it('grava uma linha JSON por ação e lista as mais recentes primeiro', async () => {
    const registro = new RegistroAuditoriaArquivo(join(diretorio, 'dados'));
    for (const revisao of [1, 2, 3]) {
      await registro.registrar(entrada(revisao));
    }
    const linhas = (await readFile(registro.caminho, 'utf8')).trim().split('\n');
    expect(linhas).toHaveLength(3);
    expect(JSON.parse(linhas[0] ?? '')).toEqual(entrada(1));
    await expect(registro.listar(2)).resolves.toEqual([entrada(3), entrada(2)]);
  });

  it('ignora linhas vazias e corrompidas', async () => {
    const registro = new RegistroAuditoriaArquivo(diretorio);
    await registro.registrar(entrada(1));
    await appendFile(registro.caminho, '\n{quebrada\n', 'utf8');
    await expect(registro.listar(10)).resolves.toEqual([entrada(1)]);
  });

  it('propaga outros erros de leitura', async () => {
    const registro = new RegistroAuditoriaArquivo(diretorio);
    await mkdir(registro.caminho);
    await expect(registro.listar(1)).rejects.toThrow();
  });
});
