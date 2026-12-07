import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  EntradaAuditoria,
  RegistroAuditoria,
} from '../../application/ports/registro-auditoria.js';

export const ARQUIVO_AUDITORIA = 'auditoria.jsonl';

export class RegistroAuditoriaArquivo implements RegistroAuditoria {
  readonly caminho: string;

  constructor(private readonly diretorio: string) {
    this.caminho = join(diretorio, ARQUIVO_AUDITORIA);
  }

  async registrar(entrada: EntradaAuditoria): Promise<void> {
    await mkdir(this.diretorio, { recursive: true });
    await appendFile(this.caminho, `${JSON.stringify(entrada)}\n`, 'utf8');
  }

  async listar(limite: number): Promise<EntradaAuditoria[]> {
    let texto: string;
    try {
      texto = await readFile(this.caminho, 'utf8');
    } catch (erro) {
      if ((erro as { code?: unknown }).code === 'ENOENT') {
        return [];
      }
      throw erro;
    }
    const entradas: EntradaAuditoria[] = [];
    const linhas = texto.split('\n');
    for (let indice = linhas.length - 1; indice >= 0 && entradas.length < limite; indice -= 1) {
      const linha = linhas[indice]?.trim() ?? '';
      if (linha === '') {
        continue;
      }
      try {
        entradas.push(JSON.parse(linha) as EntradaAuditoria);
      } catch {
        continue;
      }
    }
    return entradas;
  }
}
