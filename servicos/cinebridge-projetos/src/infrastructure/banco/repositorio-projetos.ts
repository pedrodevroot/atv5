import { randomUUID } from 'node:crypto';
import type {
  MedidasProjetos,
  ResumoMetricasProjetos,
} from '../../application/ports/medidas-projetos.js';
import {
  ErroAtualizacaoRecusada,
  type ConsultaProjetos,
  type FiltrosProjetos,
  type ProjetoDetalhado,
  type RepositorioCicloVida,
  type ResultadoProcessamento,
  type ResumoProjeto,
} from '../../application/ports/repositorio-projetos.js';
import type { AtualizacaoProjeto } from '../../contratos/atualizacoes-projetos.js';
import type { EventoProjeto } from '../../contratos/eventos-projetos.js';
import { registrarAtualizacao } from '../../domain/registro-projeto.js';
import {
  COLUNAS_PROJETO,
  deLinhaEvento,
  deLinhaProjeto,
  parametrosProjeto,
  paraResumo,
  type LinhaEvento,
  type LinhaProjeto,
} from './mapeador-projeto.js';

export interface ResultadoSql {
  readonly rows: unknown[];
  readonly rowCount: number | null;
}

export interface ExecutorSql {
  query(sql: string, parametros?: unknown[]): Promise<ResultadoSql>;
}

export interface ClienteSql extends ExecutorSql {
  release(erro?: Error | boolean): void;
}

export interface PoolSql extends ExecutorSql {
  connect(): Promise<ClienteSql>;
}

export interface OpcoesRepositorioProjetos {
  readonly gerarId?: () => string;
  readonly agora?: () => Date;
  readonly limiteEventos?: number;
}

const SELECAO_PROJETO = `SELECT ${COLUNAS_PROJETO.join(', ')} FROM projeto`;

const ATRIBUICOES_PROJETO = COLUNAS_PROJETO.slice(1)
  .map((coluna, indice) => {
    const posicao = indice + 2;
    const conversao = coluna === 'requisitos' || coluna === 'metricas' ? '::jsonb' : '';
    return `${coluna} = $${posicao}${conversao}`;
  })
  .join(', ');

const VALORES_PROJETO = COLUNAS_PROJETO.map((coluna, indice) => {
  const conversao = coluna === 'requisitos' || coluna === 'metricas' ? '::jsonb' : '';
  return `$${indice + 1}${conversao}`;
}).join(', ');

export const RESUMO_METRICAS = `
SELECT
  COALESCE((SELECT json_agg(json_build_object('genero', genero, 'status', status, 'total', total))
    FROM (SELECT genero, status, count(*) AS total FROM projeto GROUP BY genero, status) d), '[]'::json) AS distribuicao,
  COALESCE((SELECT json_agg(json_build_object('genero', genero, 'total', total))
    FROM (SELECT genero, count(*) AS total FROM projeto
      WHERE status IN ('CRIADO', 'EM_ANDAMENTO') GROUP BY genero) a), '[]'::json) AS ativos,
  COALESCE((SELECT json_agg(json_build_object('genero', genero, 'valor', valor))
    FROM (SELECT genero, sum((metricas->'equipeFormada'->>'custoTotal')::numeric) AS valor
      FROM projeto WHERE metricas ? 'equipeFormada' GROUP BY genero) r), '[]'::json) AS receita,
  (SELECT avg(extract(epoch FROM finalizado_em - criado_em)) FROM projeto
    WHERE status = 'FINALIZADO' AND finalizado_em IS NOT NULL) AS formacao_media_segundos,
  (SELECT count(*) FROM projeto WHERE status = 'FINALIZADO') AS equipes_formadas`;

interface LinhaResumoMetricas {
  readonly distribuicao: readonly { genero: string; status: string; total: number | string }[];
  readonly ativos: readonly { genero: string; total: number | string }[];
  readonly receita: readonly { genero: string; valor: number | string }[];
  readonly formacao_media_segundos: number | string | null;
  readonly equipes_formadas: number | string;
}

export const SQL = {
  BUSCAR_EVENTO:
    'SELECT evento_saida, publicado FROM evento_projeto WHERE evento_id = $1 FOR UPDATE',
  BUSCAR_PROJETO: `${SELECAO_PROJETO} WHERE id = $1 FOR UPDATE`,
  INSERIR_PROJETO: `INSERT INTO projeto (${COLUNAS_PROJETO.join(', ')}) VALUES (${VALORES_PROJETO})`,
  ATUALIZAR_PROJETO: `UPDATE projeto SET ${ATRIBUICOES_PROJETO} WHERE id = $1`,
  INSERIR_EVENTO:
    'INSERT INTO evento_projeto (evento_id, projeto_id, tipo, ocorrido_em, correlacao_id, dados, evento_saida) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)',
  MARCAR_PUBLICADO: 'UPDATE evento_projeto SET publicado = true WHERE evento_id = $1',
  OBTER_PROJETO: `${SELECAO_PROJETO} WHERE id = $1`,
  LISTAR_EVENTOS:
    "SELECT evento_id, tipo, ocorrido_em, recebido_em, correlacao_id, evento_saida->>'id' AS evento_saida_id, evento_saida->>'tipo' AS evento_saida_tipo, publicado FROM evento_projeto WHERE projeto_id = $1 ORDER BY ocorrido_em DESC, recebido_em DESC LIMIT $2",
  LISTAR_PROJETOS: `${SELECAO_PROJETO} WHERE ($1::varchar IS NULL OR produtor_id = $1) AND ($2::varchar IS NULL OR status = $2) ORDER BY atualizado_em DESC, id LIMIT $3`,
} as const;

interface LinhaEventoExistente {
  readonly evento_saida: EventoProjeto;
  readonly publicado: boolean;
}

export const CLASSE_ERRO_DADOS = '22';

export function ehErroDeDados(erro: unknown): boolean {
  const codigo = (erro as { code?: unknown } | null)?.code;
  return typeof codigo === 'string' && codigo.startsWith(CLASSE_ERRO_DADOS);
}

function comoErro(erro: unknown): Error {
  return erro instanceof Error ? erro : new Error(String(erro));
}

export class RepositorioProjetos
  implements RepositorioCicloVida, ConsultaProjetos, MedidasProjetos
{
  private readonly gerarId: () => string;
  private readonly agora: () => Date;
  private readonly limiteEventos: number;

  constructor(
    private readonly pool: PoolSql,
    opcoes: OpcoesRepositorioProjetos = {},
  ) {
    this.gerarId = opcoes.gerarId ?? randomUUID;
    this.agora = opcoes.agora ?? (() => new Date());
    this.limiteEventos = opcoes.limiteEventos ?? 50;
  }

  async processarAtualizacao(atualizacao: AtualizacaoProjeto): Promise<ResultadoProcessamento> {
    const cliente = await this.pool.connect();
    let conexaoQuebrada: Error | undefined;
    try {
      await cliente.query('BEGIN');
      const resultado = await this.registrarNaTransacao(cliente, atualizacao);
      await cliente.query('COMMIT');
      return resultado;
    } catch (erro) {
      try {
        await cliente.query('ROLLBACK');
      } catch (falhaRollback) {
        conexaoQuebrada = comoErro(falhaRollback);
      }
      if (ehErroDeDados(erro)) {
        throw new ErroAtualizacaoRecusada(
          `O banco recusou a atualização ${atualizacao.id}: ${comoErro(erro).message}`,
          { cause: erro },
        );
      }
      throw erro;
    } finally {
      cliente.release(conexaoQuebrada);
    }
  }

  async marcarPublicado(eventoId: string): Promise<void> {
    await this.pool.query(SQL.MARCAR_PUBLICADO, [eventoId]);
  }

  async obter(id: string): Promise<ProjetoDetalhado | undefined> {
    const projetos = await this.pool.query(SQL.OBTER_PROJETO, [id]);
    const linha = projetos.rows[0] as LinhaProjeto | undefined;
    if (linha === undefined) {
      return undefined;
    }
    const eventos = await this.pool.query(SQL.LISTAR_EVENTOS, [id, this.limiteEventos]);
    return {
      ...paraResumo(deLinhaProjeto(linha)),
      eventos: (eventos.rows as LinhaEvento[]).map(deLinhaEvento),
    };
  }

  async listar(filtros: FiltrosProjetos): Promise<readonly ResumoProjeto[]> {
    const resultado = await this.pool.query(SQL.LISTAR_PROJETOS, [
      filtros.produtorId ?? null,
      filtros.status ?? null,
      filtros.limite,
    ]);
    return (resultado.rows as LinhaProjeto[]).map((linha) => paraResumo(deLinhaProjeto(linha)));
  }

  async resumoMetricas(): Promise<ResumoMetricasProjetos> {
    const resultado = await this.pool.query(RESUMO_METRICAS);
    const linha = resultado.rows[0] as LinhaResumoMetricas | undefined;
    return {
      distribuicao: (linha?.distribuicao ?? []).map((item) => ({
        genero: item.genero,
        status: item.status,
        total: Number(item.total),
      })),
      ativos: (linha?.ativos ?? []).map((item) => ({
        genero: item.genero,
        total: Number(item.total),
      })),
      receitaPotencial: (linha?.receita ?? []).map((item) => ({
        genero: item.genero,
        valor: Number(item.valor),
      })),
      formacaoMediaSegundos:
        linha?.formacao_media_segundos == null ? undefined : Number(linha.formacao_media_segundos),
      equipesFormadas: Number(linha?.equipes_formadas ?? 0),
    };
  }

  private async registrarNaTransacao(
    cliente: ClienteSql,
    atualizacao: AtualizacaoProjeto,
  ): Promise<ResultadoProcessamento> {
    const eventos = await cliente.query(SQL.BUSCAR_EVENTO, [atualizacao.id]);
    const existente = eventos.rows[0] as LinhaEventoExistente | undefined;
    if (existente !== undefined) {
      return {
        situacao: existente.publicado ? 'repetida' : 'pendente',
        eventoSaida: existente.evento_saida,
      };
    }

    const projetoId = atualizacao.dados.projeto.id;
    const projetos = await cliente.query(SQL.BUSCAR_PROJETO, [projetoId]);
    const linha = projetos.rows[0] as LinhaProjeto | undefined;
    const atual = linha === undefined ? undefined : deLinhaProjeto(linha);

    const { registro, eventoSaida } = registrarAtualizacao(atual, atualizacao, {
      idEventoSaida: this.gerarId(),
      agora: this.agora(),
    });

    await cliente.query(
      atual === undefined ? SQL.INSERIR_PROJETO : SQL.ATUALIZAR_PROJETO,
      parametrosProjeto(registro),
    );
    await cliente.query(SQL.INSERIR_EVENTO, [
      atualizacao.id,
      projetoId,
      atualizacao.tipo,
      atualizacao.ocorridoEm,
      atualizacao.correlacaoId ?? null,
      JSON.stringify(atualizacao.dados.evento),
      JSON.stringify(eventoSaida),
    ]);
    return { situacao: 'registrada', eventoSaida };
  }
}
