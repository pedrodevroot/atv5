import {
  chaveAcao,
  intervaloVencido,
  type ConfiguracaoCache,
  type EstadoGovernanca,
} from '../estado-governanca.js';
import { REGRAS, formatarNumero, naoAcionada, semDados, valido, type Decisao } from './decisao.js';

export interface ParametrosCache {
  readonly acertoMinimo: number;
  readonly acertoMaximo: number;
  readonly janela: string;
  readonly consultasMinimas: number;
  readonly intervaloMinimoMs: number;
  readonly ttlMinimoMs: number;
  readonly ttlMaximoMs: number;
  readonly maximoLimite: number;
}

export interface MedicaoCache {
  readonly acertos: number | undefined;
  readonly consultas: number | undefined;
}

function percentual(taxa: number): string {
  return `${formatarNumero(taxa * 100)}%`;
}

export function decidirCache(
  medicao: MedicaoCache,
  estado: EstadoGovernanca,
  parametros: ParametrosCache,
  agora: Date,
): Decisao {
  const { consultas } = medicao;
  if (!valido(consultas) || consultas <= 0) {
    return semDados('Sem consultas ao cache de recomendações na janela');
  }
  if (consultas < parametros.consultasMinimas) {
    return naoAcionada(
      `Apenas ${formatarNumero(consultas)} consultas ao cache na janela de ${parametros.janela} (mínimo ${parametros.consultasMinimas})`,
    );
  }
  if (!intervaloVencido(estado, chaveAcao(REGRAS.CACHE), agora, parametros.intervaloMinimoMs)) {
    return naoAcionada('Intervalo mínimo desde o último ajuste do cache ainda não venceu');
  }
  const acertos = valido(medicao.acertos) ? medicao.acertos : 0;
  const taxa = acertos / consultas;
  const medicaoAuditada = {
    valor: taxa,
    acertos,
    consultas,
    janela: parametros.janela,
  };
  const antes = estado.cache;

  if (taxa < parametros.acertoMinimo) {
    const limiteTexto = `abaixo de ${percentual(parametros.acertoMinimo)} (${percentual(taxa)})`;
    if (antes.ttlMs < parametros.ttlMaximoMs) {
      const depois: ConfiguracaoCache = {
        ...antes,
        ttlMs: Math.min(antes.ttlMs * 2, parametros.ttlMaximoMs),
      };
      return {
        tipo: 'agir',
        acao: 'aumentar-ttl-cache',
        motivo: `Taxa de acerto do cache ${limiteTexto}`,
        descricao: `Auditoria: TTL do cache de recomendações aumentado de ${antes.ttlMs} ms para ${depois.ttlMs} ms`,
        medicao: { ...medicaoAuditada, limite: parametros.acertoMinimo },
        antes: { cache: antes },
        depois: { cache: depois },
        alteracao: { cache: depois },
      };
    }
    if (antes.maximo < parametros.maximoLimite) {
      const depois: ConfiguracaoCache = {
        ...antes,
        maximo: Math.min(antes.maximo * 2, parametros.maximoLimite),
      };
      return {
        tipo: 'agir',
        acao: 'aumentar-capacidade-cache',
        motivo: `Taxa de acerto do cache ${limiteTexto}; TTL já no teto de ${parametros.ttlMaximoMs} ms`,
        descricao: `Auditoria: capacidade do cache de recomendações aumentada de ${antes.maximo} para ${depois.maximo}`,
        medicao: { ...medicaoAuditada, limite: parametros.acertoMinimo },
        antes: { cache: antes },
        depois: { cache: depois },
        alteracao: { cache: depois },
      };
    }
    return naoAcionada(
      `Taxa de acerto do cache ${limiteTexto}, mas TTL e capacidade já estão nos tetos`,
      true,
    );
  }

  if (taxa > parametros.acertoMaximo) {
    if (antes.ttlMs <= parametros.ttlMinimoMs) {
      return naoAcionada(
        `Taxa de acerto do cache acima de ${percentual(parametros.acertoMaximo)}, mas o TTL já está no piso de ${parametros.ttlMinimoMs} ms`,
        true,
      );
    }
    const depois: ConfiguracaoCache = {
      ...antes,
      ttlMs: Math.max(Math.floor(antes.ttlMs / 2), parametros.ttlMinimoMs),
    };
    return {
      tipo: 'agir',
      acao: 'reduzir-ttl-cache',
      motivo: `Taxa de acerto do cache acima de ${percentual(parametros.acertoMaximo)} (${percentual(taxa)}); TTL reduzido para evitar dados desatualizados`,
      descricao: `Auditoria: TTL do cache de recomendações reduzido de ${antes.ttlMs} ms para ${depois.ttlMs} ms`,
      medicao: { ...medicaoAuditada, limite: parametros.acertoMaximo },
      antes: { cache: antes },
      depois: { cache: depois },
      alteracao: { cache: depois },
    };
  }

  return naoAcionada(`Taxa de acerto do cache de ${percentual(taxa)} dentro da faixa`);
}
