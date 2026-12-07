import { Counter, Histogram, Registry, collectDefaultMetrics } from 'prom-client';

export const METRICA_HTTP_REQUISICOES = 'cinebridge_http_requisicoes_total';
export const METRICA_HTTP_DURACAO = 'cinebridge_http_requisicao_duracao_segundos';
export const METRICA_HTTP_TAMANHO_REQUISICAO = 'cinebridge_http_requisicao_tamanho_bytes';
export const METRICA_HTTP_TAMANHO_RESPOSTA = 'cinebridge_http_resposta_tamanho_bytes';
export const METRICA_MENSAGENS_PUBLICADAS = 'cinebridge_mensagens_publicadas_total';
export const METRICA_MENSAGENS_CONSUMIDAS = 'cinebridge_mensagens_consumidas_total';
export const METRICA_MENSAGEM_PROCESSAMENTO = 'cinebridge_mensagem_processamento_segundos';

export const BUCKETS_DURACAO_SEGUNDOS: readonly number[] = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10,
];
export const BUCKETS_TAMANHO_BYTES: readonly number[] = [
  100, 1_000, 10_000, 100_000, 1_000_000, 10_000_000,
];

export type RotulosHttp = 'metodo' | 'rota' | 'status';

export interface OpcoesMetricas {
  readonly servico: string;
}

export interface Metricas {
  readonly servico: string;
  readonly registro: Registry;
  readonly httpRequisicoes: Counter<RotulosHttp>;
  readonly httpDuracao: Histogram<RotulosHttp>;
  readonly httpTamanhoRequisicao: Histogram<'metodo' | 'rota'>;
  readonly httpTamanhoResposta: Histogram<RotulosHttp>;
  readonly mensagensPublicadas: Counter<'destino' | 'tipo' | 'resultado'>;
  readonly mensagensConsumidas: Counter<'fila' | 'resultado'>;
  readonly mensagemProcessamento: Histogram<'fila'>;
}

export function criarMetricas(opcoes: OpcoesMetricas): Metricas {
  const registro = new Registry();
  registro.setDefaultLabels({ servico: opcoes.servico });
  collectDefaultMetrics({ register: registro });
  const registradores = [registro];

  return {
    servico: opcoes.servico,
    registro,
    httpRequisicoes: new Counter({
      name: METRICA_HTTP_REQUISICOES,
      help: 'Requisições HTTP atendidas, por método, rota e status',
      labelNames: ['metodo', 'rota', 'status'],
      registers: registradores,
    }),
    httpDuracao: new Histogram({
      name: METRICA_HTTP_DURACAO,
      help: 'Tempo de resposta das requisições HTTP em segundos',
      labelNames: ['metodo', 'rota', 'status'],
      buckets: [...BUCKETS_DURACAO_SEGUNDOS],
      registers: registradores,
    }),
    httpTamanhoRequisicao: new Histogram({
      name: METRICA_HTTP_TAMANHO_REQUISICAO,
      help: 'Tamanho do corpo das requisições HTTP em bytes',
      labelNames: ['metodo', 'rota'],
      buckets: [...BUCKETS_TAMANHO_BYTES],
      registers: registradores,
    }),
    httpTamanhoResposta: new Histogram({
      name: METRICA_HTTP_TAMANHO_RESPOSTA,
      help: 'Tamanho do payload das respostas HTTP em bytes',
      labelNames: ['metodo', 'rota', 'status'],
      buckets: [...BUCKETS_TAMANHO_BYTES],
      registers: registradores,
    }),
    mensagensPublicadas: new Counter({
      name: METRICA_MENSAGENS_PUBLICADAS,
      help: 'Mensagens publicadas no RabbitMQ, por destino, tipo e resultado da confirmação',
      labelNames: ['destino', 'tipo', 'resultado'],
      registers: registradores,
    }),
    mensagensConsumidas: new Counter({
      name: METRICA_MENSAGENS_CONSUMIDAS,
      help: 'Mensagens consumidas do RabbitMQ, por fila e resultado',
      labelNames: ['fila', 'resultado'],
      registers: registradores,
    }),
    mensagemProcessamento: new Histogram({
      name: METRICA_MENSAGEM_PROCESSAMENTO,
      help: 'Tempo de processamento das mensagens consumidas em segundos',
      labelNames: ['fila'],
      buckets: [...BUCKETS_DURACAO_SEGUNDOS],
      registers: registradores,
    }),
  };
}
