import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import Type from 'typebox';
import { Compile } from 'typebox/compile';
import type { RepositorioEstado } from '../../application/ports/repositorio-estado.js';
import type { EstadoGovernanca } from '../../domain/estado-governanca.js';

export const ARQUIVO_ESTADO = 'estado.json';

export const EsquemaEstadoGovernanca = Type.Object({
  revisao: Type.Integer({ minimum: 0 }),
  estrategiaPrincipal: Type.Union([Type.String({ minLength: 1, maxLength: 64 }), Type.Null()]),
  cache: Type.Object({
    ttlMs: Type.Integer({ minimum: 1_000, maximum: 86_400_000 }),
    maximo: Type.Integer({ minimum: 1, maximum: 100_000 }),
  }),
  rastreamento: Type.Object({ amostragem: Type.Number({ minimum: 0, maximum: 1 }) }),
  ultimaAcao: Type.Record(Type.String(), Type.String()),
});

const validadorEstado = Compile(EsquemaEstadoGovernanca);

export class ErroEstado extends Error {
  constructor(mensagem: string, opcoes?: { cause?: unknown }) {
    super(mensagem, opcoes);
    this.name = 'ErroEstado';
  }
}

function ehAusente(erro: unknown): boolean {
  return (erro as { code?: unknown }).code === 'ENOENT';
}

export class RepositorioEstadoArquivo implements RepositorioEstado {
  readonly caminho: string;

  constructor(private readonly diretorio: string) {
    this.caminho = join(diretorio, ARQUIVO_ESTADO);
  }

  async carregar(): Promise<EstadoGovernanca | undefined> {
    let texto: string;
    try {
      texto = await readFile(this.caminho, 'utf8');
    } catch (erro) {
      if (ehAusente(erro)) {
        return undefined;
      }
      throw erro;
    }
    let valor: unknown;
    try {
      valor = JSON.parse(texto);
    } catch (erro) {
      throw new ErroEstado(`Arquivo de estado ${this.caminho} não é JSON válido`, { cause: erro });
    }
    if (!validadorEstado.Check(valor)) {
      throw new ErroEstado(`Arquivo de estado ${this.caminho} fora do formato esperado`);
    }
    return valor;
  }

  async salvar(estado: EstadoGovernanca): Promise<void> {
    await mkdir(this.diretorio, { recursive: true });
    const temporario = `${this.caminho}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporario, `${JSON.stringify(estado, null, 2)}\n`, 'utf8');
      await rename(temporario, this.caminho);
    } catch (erro) {
      await rm(temporario, { force: true });
      throw erro;
    }
  }
}
