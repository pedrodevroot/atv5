import { coberturaSuficiente } from '../duracao.js';
import type { EstadoGovernanca } from '../estado-governanca.js';
import { formatarNumero, naoAcionada, semDados, valido, type Decisao } from './decisao.js';

export interface ParametrosLatencia {
  readonly limiteS: number;
  readonly janela: string;
  readonly passo: string;
  readonly estrategiaRapida: string;
}

export interface MedicaoLatencia {
  readonly minimo: number | undefined;
  readonly amostras: number | undefined;
}

export function decidirLatencia(
  medicao: MedicaoLatencia,
  estado: EstadoGovernanca,
  parametros: ParametrosLatencia,
): Decisao {
  const { minimo, amostras } = medicao;
  if (!valido(minimo) || !valido(amostras) || amostras === 0) {
    return semDados('Sem amostras de latência do recomendador principal');
  }
  if (!coberturaSuficiente(amostras, parametros.janela, parametros.passo)) {
    return naoAcionada(
      `Cobertura insuficiente: ${amostras} amostras na janela de ${parametros.janela}`,
    );
  }
  if (minimo <= parametros.limiteS) {
    return naoAcionada(
      `Latência mínima de ${formatarNumero(minimo)} s dentro do limite de ${formatarNumero(parametros.limiteS)} s`,
    );
  }
  if (estado.estrategiaPrincipal === parametros.estrategiaRapida) {
    return naoAcionada(`A estratégia principal já é ${parametros.estrategiaRapida}`);
  }
  return {
    tipo: 'agir',
    acao: 'alternar-estrategia',
    motivo: `Latência média do recomendador principal acima de ${formatarNumero(parametros.limiteS)} s em todas as amostras de ${parametros.janela} (mínima ${formatarNumero(minimo)} s)`,
    descricao: `Auditoria: estratégia principal alterada para ${parametros.estrategiaRapida}`,
    medicao: {
      valor: minimo,
      limite: parametros.limiteS,
      janela: parametros.janela,
      amostras,
    },
    antes: { estrategiaPrincipal: estado.estrategiaPrincipal },
    depois: { estrategiaPrincipal: parametros.estrategiaRapida },
    alteracao: { estrategiaPrincipal: parametros.estrategiaRapida },
  };
}
