import { Gauge } from 'prom-client';
import type {
  MedidasProjetos,
  ResumoMetricasProjetos,
} from '../../application/ports/medidas-projetos.js';
import type { Metricas } from '../observabilidade/metricas.js';

export const METRICA_PROJETOS_ATIVOS = 'cinebridge_projetos_ativos';
export const METRICA_PROJETOS = 'cinebridge_projetos';
export const METRICA_FORMACAO_EQUIPE_MEDIA = 'cinebridge_formacao_equipe_segundos_media';
export const METRICA_EQUIPES_FORMADAS = 'cinebridge_equipes_formadas';
export const METRICA_RECEITA_POTENCIAL = 'cinebridge_receita_potencial_reais';

export interface LoggerMedidores {
  warn(dados: object, mensagem: string): void;
}

export interface MedidoresProjetos {
  readonly ativos: Gauge<'genero'>;
  readonly distribuicao: Gauge<'genero' | 'status'>;
  readonly formacaoMedia: Gauge;
  readonly equipesFormadas: Gauge;
  readonly receitaPotencial: Gauge<'genero'>;
}

export function registrarMedidoresProjetos(
  metricas: Metricas,
  medidas: MedidasProjetos,
  logger: LoggerMedidores,
): MedidoresProjetos {
  let leitura: Promise<ResumoMetricasProjetos | undefined> | undefined;

  const resumo = (): Promise<ResumoMetricasProjetos | undefined> => {
    leitura ??= medidas
      .resumoMetricas()
      .catch((erro: unknown) => {
        logger.warn(
          { err: erro },
          'Não foi possível medir os projetos no banco; mantendo os últimos valores',
        );
        return undefined;
      })
      .finally(() => {
        leitura = undefined;
      });
    return leitura;
  };

  const registros = [metricas.registro];
  return {
    ativos: new Gauge({
      name: METRICA_PROJETOS_ATIVOS,
      help: 'Projetos ativos (criados ou em andamento) por gênero',
      labelNames: ['genero'],
      registers: registros,
      async collect() {
        const dados = await resumo();
        if (dados === undefined) {
          return;
        }
        this.reset();
        for (const { genero, total } of dados.ativos) {
          this.set({ genero }, total);
        }
      },
    }),
    distribuicao: new Gauge({
      name: METRICA_PROJETOS,
      help: 'Projetos por gênero e status',
      labelNames: ['genero', 'status'],
      registers: registros,
      async collect() {
        const dados = await resumo();
        if (dados === undefined) {
          return;
        }
        this.reset();
        for (const { genero, status, total } of dados.distribuicao) {
          this.set({ genero, status }, total);
        }
      },
    }),
    formacaoMedia: new Gauge({
      name: METRICA_FORMACAO_EQUIPE_MEDIA,
      help: 'Tempo médio em segundos entre a criação e a finalização dos projetos',
      registers: registros,
      async collect() {
        const dados = await resumo();
        if (dados === undefined) {
          return;
        }
        if (dados.formacaoMediaSegundos === undefined) {
          this.remove();
          return;
        }
        this.set(dados.formacaoMediaSegundos);
      },
    }),
    equipesFormadas: new Gauge({
      name: METRICA_EQUIPES_FORMADAS,
      help: 'Equipes formadas (projetos finalizados)',
      registers: registros,
      async collect() {
        const dados = await resumo();
        if (dados !== undefined) {
          this.set(dados.equipesFormadas);
        }
      },
    }),
    receitaPotencial: new Gauge({
      name: METRICA_RECEITA_POTENCIAL,
      help: 'Receita potencial em reais: soma do custo total das equipes formadas, por gênero',
      labelNames: ['genero'],
      registers: registros,
      async collect() {
        const dados = await resumo();
        if (dados === undefined) {
          return;
        }
        this.reset();
        for (const { genero, valor } of dados.receitaPotencial) {
          this.set({ genero }, valor);
        }
      },
    }),
  };
}
