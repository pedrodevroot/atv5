import { Gauge } from 'prom-client';
import type { LoggerServico } from '../../application/ports/logger-servico.js';
import type { MedidasProfissionais } from '../../application/ports/medidas-profissionais.js';
import type { Metricas } from '../observabilidade/metricas.js';

export const METRICA_PROFISSIONAIS_CADASTRADOS = 'cinebridge_profissionais_cadastrados';
export const METRICA_PROFISSIONAIS_POR_ESPECIALIDADE = 'cinebridge_profissionais_por_especialidade';

export interface MedidoresProfissionais {
  readonly cadastrados: Gauge;
  readonly porEspecialidade: Gauge<'especialidade'>;
}

export function registrarMedidoresProfissionais(
  metricas: Metricas,
  medidas: MedidasProfissionais,
  logger: LoggerServico,
): MedidoresProfissionais {
  return {
    cadastrados: new Gauge({
      name: METRICA_PROFISSIONAIS_CADASTRADOS,
      help: 'Profissionais cadastrados no banco do serviço',
      registers: [metricas.registro],
      async collect() {
        try {
          this.set(await medidas.contar());
        } catch (erro) {
          logger.warn(
            { err: erro, metrica: METRICA_PROFISSIONAIS_CADASTRADOS },
            'Não foi possível medir os profissionais cadastrados; mantendo o último valor',
          );
        }
      },
    }),
    porEspecialidade: new Gauge({
      name: METRICA_PROFISSIONAIS_POR_ESPECIALIDADE,
      help: 'Profissionais cadastrados por especialidade',
      labelNames: ['especialidade'],
      registers: [metricas.registro],
      async collect() {
        try {
          const contagens = await medidas.contarPorEspecialidade();
          this.reset();
          for (const { especialidade, total } of contagens) {
            this.set({ especialidade }, total);
          }
        } catch (erro) {
          logger.warn(
            { err: erro, metrica: METRICA_PROFISSIONAIS_POR_ESPECIALIDADE },
            'Não foi possível medir os profissionais por especialidade; mantendo o último valor',
          );
        }
      },
    }),
  };
}
