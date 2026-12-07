import { duracaoEmMs } from '../duracao.js';
import { chaveAcao, intervaloVencido, type EstadoGovernanca } from '../estado-governanca.js';
import { REGRAS, formatarNumero, naoAcionada, semDados, valido, type Decisao } from './decisao.js';

export const VOLUME_LOKI = 'cinebridge-loki-dados';
export const VOLUME_JAEGER = 'cinebridge-jaeger-dados';
export const ALVO_LOGS = 'logs';
export const ALVO_TRACES = 'traces';
export const RETENCAO_LOKI = '7d';

export interface ParametrosVolumes {
  readonly janela: string;
  readonly intervaloMinimoMs: number;
  readonly logsCrescimentoBytes: number;
  readonly logsReter: string;
  readonly logsSeletor: string;
  readonly tracesCrescimentoBytes: number;
  readonly tracesAmostragemMinima: number;
}

export interface PeriodoExclusao {
  readonly inicio: Date;
  readonly fim: Date;
}

export function periodoExclusaoLogs(agora: Date, reter: string): PeriodoExclusao {
  return {
    inicio: new Date(agora.getTime() - duracaoEmMs(RETENCAO_LOKI)),
    fim: new Date(agora.getTime() - duracaoEmMs(reter)),
  };
}

function bytesMiB(bytes: number): string {
  return `${formatarNumero(bytes / 1_048_576)} MiB`;
}

export function decidirRotacaoLogs(
  crescimento: number | undefined,
  estado: EstadoGovernanca,
  parametros: ParametrosVolumes,
  agora: Date,
): Decisao {
  if (!valido(crescimento)) {
    return semDados(`Sem amostras do volume ${VOLUME_LOKI}`);
  }
  if (crescimento <= parametros.logsCrescimentoBytes) {
    return naoAcionada(
      `Volume ${VOLUME_LOKI} cresceu ${bytesMiB(crescimento)} em ${parametros.janela}, dentro do limite`,
    );
  }
  if (
    !intervaloVencido(
      estado,
      chaveAcao(REGRAS.VOLUMES, ALVO_LOGS),
      agora,
      parametros.intervaloMinimoMs,
    )
  ) {
    return naoAcionada('Intervalo mínimo desde a última rotação de logs ainda não venceu');
  }
  const periodo = periodoExclusaoLogs(agora, parametros.logsReter);
  return {
    tipo: 'agir',
    acao: 'rotacionar-logs',
    motivo: `Volume ${VOLUME_LOKI} cresceu ${bytesMiB(crescimento)} em ${parametros.janela} (limite ${bytesMiB(parametros.logsCrescimentoBytes)})`,
    descricao: `Auditoria: exclusão de logs anteriores a ${periodo.fim.toISOString()} solicitada ao Loki`,
    medicao: {
      valor: crescimento,
      limite: parametros.logsCrescimentoBytes,
      janela: parametros.janela,
      volume: VOLUME_LOKI,
    },
    antes: { reter: parametros.logsReter },
    depois: {
      seletor: parametros.logsSeletor,
      inicio: periodo.inicio.toISOString(),
      fim: periodo.fim.toISOString(),
    },
  };
}

export function decidirCompactacaoTraces(
  crescimento: number | undefined,
  estado: EstadoGovernanca,
  parametros: ParametrosVolumes,
  agora: Date,
): Decisao {
  if (!valido(crescimento)) {
    return semDados(`Sem amostras do volume ${VOLUME_JAEGER}`);
  }
  if (crescimento <= parametros.tracesCrescimentoBytes) {
    return naoAcionada(
      `Volume ${VOLUME_JAEGER} cresceu ${bytesMiB(crescimento)} em ${parametros.janela}, dentro do limite`,
    );
  }
  const amostragem = estado.rastreamento.amostragem;
  if (amostragem <= parametros.tracesAmostragemMinima) {
    return naoAcionada(
      `A amostragem de traces já está no piso de ${formatarNumero(parametros.tracesAmostragemMinima)}`,
      true,
    );
  }
  if (
    !intervaloVencido(
      estado,
      chaveAcao(REGRAS.VOLUMES, ALVO_TRACES),
      agora,
      parametros.intervaloMinimoMs,
    )
  ) {
    return naoAcionada('Intervalo mínimo desde a última compactação de traces ainda não venceu');
  }
  const nova = Math.max(amostragem / 2, parametros.tracesAmostragemMinima);
  return {
    tipo: 'agir',
    acao: 'reduzir-amostragem-traces',
    motivo: `Volume ${VOLUME_JAEGER} cresceu ${bytesMiB(crescimento)} em ${parametros.janela} (limite ${bytesMiB(parametros.tracesCrescimentoBytes)})`,
    descricao: `Auditoria: amostragem de traces reduzida de ${formatarNumero(amostragem)} para ${formatarNumero(nova)}`,
    medicao: {
      valor: crescimento,
      limite: parametros.tracesCrescimentoBytes,
      janela: parametros.janela,
      volume: VOLUME_JAEGER,
    },
    antes: { rastreamento: { amostragem } },
    depois: { rastreamento: { amostragem: nova } },
    alteracao: { rastreamento: { amostragem: nova } },
  };
}
