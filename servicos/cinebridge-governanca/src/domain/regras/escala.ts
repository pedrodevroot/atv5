import { coberturaSuficiente } from '../duracao.js';
import { chaveAcao, intervaloVencido, type EstadoGovernanca } from '../estado-governanca.js';
import { REGRAS, formatarNumero, naoAcionada, semDados, valido, type Decisao } from './decisao.js';

export interface ParametrosEscala {
  readonly cpuAltaPercentual: number;
  readonly cpuAltaJanela: string;
  readonly cpuBaixaPercentual: number;
  readonly cpuBaixaJanela: string;
  readonly passo: string;
  readonly replicasMaximas: number;
  readonly intervaloMinimoMs: number;
}

export interface MedicaoEscala {
  readonly minimoAlta: number | undefined;
  readonly amostrasAlta: number | undefined;
  readonly maximoBaixa: number | undefined;
  readonly amostrasBaixa: number | undefined;
  readonly replicas: number;
}

export function decidirEscala(
  servico: string,
  medicao: MedicaoEscala,
  estado: EstadoGovernanca,
  parametros: ParametrosEscala,
  agora: Date,
): Decisao {
  const { minimoAlta, amostrasAlta, maximoBaixa, amostrasBaixa, replicas } = medicao;
  const temAlta = valido(minimoAlta) && valido(amostrasAlta) && amostrasAlta > 0;
  const temBaixa = valido(maximoBaixa) && valido(amostrasBaixa) && amostrasBaixa > 0;
  if (!temAlta && !temBaixa) {
    return semDados(`Sem amostras de CPU de ${servico}`);
  }

  const subir =
    temAlta &&
    coberturaSuficiente(amostrasAlta, parametros.cpuAltaJanela, parametros.passo) &&
    minimoAlta > parametros.cpuAltaPercentual;
  const descer =
    temBaixa &&
    coberturaSuficiente(amostrasBaixa, parametros.cpuBaixaJanela, parametros.passo) &&
    maximoBaixa < parametros.cpuBaixaPercentual;

  if (subir && replicas >= parametros.replicasMaximas) {
    return naoAcionada(
      `CPU de ${servico} alta, mas o serviço já tem ${replicas} réplica(s) (máximo ${parametros.replicasMaximas})`,
      true,
    );
  }
  if (descer && replicas === 0) {
    return naoAcionada(`CPU de ${servico} baixa e sem réplicas para encerrar`);
  }
  if (!subir && !descer) {
    return naoAcionada(`CPU de ${servico} sem condição de escala`);
  }
  if (
    !intervaloVencido(
      estado,
      chaveAcao(REGRAS.ESCALA, servico),
      agora,
      parametros.intervaloMinimoMs,
    )
  ) {
    return naoAcionada(`Intervalo mínimo desde a última escala de ${servico} ainda não venceu`);
  }

  if (subir) {
    return {
      tipo: 'agir',
      acao: 'criar-replica',
      motivo: `CPU média de ${servico} acima de ${formatarNumero(parametros.cpuAltaPercentual)}% em todas as amostras de ${parametros.cpuAltaJanela} (mínima ${formatarNumero(minimoAlta)}%)`,
      descricao: `Auditoria: nova réplica de ${servico} criada`,
      medicao: {
        valor: minimoAlta,
        limite: parametros.cpuAltaPercentual,
        janela: parametros.cpuAltaJanela,
        amostras: amostrasAlta,
        servico,
      },
      antes: { servico, replicas },
      depois: { servico, replicas: replicas + 1 },
    };
  }
  return {
    tipo: 'agir',
    acao: 'remover-replicas',
    motivo: `CPU média de ${servico} abaixo de ${formatarNumero(parametros.cpuBaixaPercentual)}% em todas as amostras de ${parametros.cpuBaixaJanela} (máxima ${formatarNumero(maximoBaixa ?? 0)}%)`,
    descricao: `Auditoria: réplicas de ${servico} encerradas`,
    medicao: {
      valor: maximoBaixa ?? 0,
      limite: parametros.cpuBaixaPercentual,
      janela: parametros.cpuBaixaJanela,
      amostras: amostrasBaixa ?? 0,
      servico,
    },
    antes: { servico, replicas },
    depois: { servico, replicas: 0 },
  };
}
