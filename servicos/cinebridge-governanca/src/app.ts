import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify, { LogController, type FastifyBaseLogger } from 'fastify';
import Type from 'typebox';
import { tratarErro } from './api/tratador-erros.js';
import type { ConsultarSaude } from './application/consultar-saude.js';
import type { RegistroAuditoria } from './application/ports/registro-auditoria.js';
import { registrarMetricasHttp } from './infrastructure/observabilidade/metricas-http.js';
import type { Metricas } from './infrastructure/observabilidade/metricas.js';
import { registrarRastreamentoHttp } from './infrastructure/observabilidade/rastreamento-http.js';

export interface DependenciasApi {
  consultarSaude: ConsultarSaude;
  auditoria: Pick<RegistroAuditoria, 'listar'>;
  metricas: Metricas;
}

export interface OpcoesApp {
  logger?: FastifyBaseLogger;
}

export const ROTA_SAUDE = '/health';
export const LIMITE_PADRAO_AUDITORIA = 50;
export const LIMITE_MAXIMO_AUDITORIA = 1000;

const EstadoDependencia = Type.Union([Type.Literal('disponivel'), Type.Literal('indisponivel')]);

const RespostaSaude = Type.Object({
  status: Type.Union([Type.Literal('ok'), Type.Literal('degradado')]),
  timestamp: Type.String({ format: 'date-time' }),
  dependencias: Type.Record(Type.String(), EstadoDependencia),
});

const FiltroAuditoria = Type.Object({
  limite: Type.Integer({
    minimum: 1,
    maximum: LIMITE_MAXIMO_AUDITORIA,
    default: LIMITE_PADRAO_AUDITORIA,
  }),
});

const EntradaAuditoriaResposta = Type.Object({
  timestamp: Type.String(),
  regra: Type.String(),
  acao: Type.String(),
  motivo: Type.String(),
  medicao: Type.Record(Type.String(), Type.Unknown()),
  antes: Type.Record(Type.String(), Type.Unknown()),
  depois: Type.Record(Type.String(), Type.Unknown()),
  revisao: Type.Integer(),
  traceId: Type.Optional(Type.String()),
});

const RespostaAuditoria = Type.Object({ entradas: Type.Array(EntradaAuditoriaResposta) });

const RespostaErro = Type.Object({
  codigo: Type.String(),
  mensagem: Type.String(),
  detalhes: Type.Optional(Type.Array(Type.String())),
});

export function construirApp(dependencias: DependenciasApi, opcoes: OpcoesApp = {}) {
  const app = Fastify({
    logController: new LogController({ requestIdLogLabel: 'idRequisicao' }),
    ...(opcoes.logger ? { loggerInstance: opcoes.logger } : { logger: false }),
  }).withTypeProvider<TypeBoxTypeProvider>();

  registrarRastreamentoHttp(app, { rotasIgnoradas: [ROTA_SAUDE] });
  registrarMetricasHttp(app, dependencias.metricas, { rotasIgnoradas: [ROTA_SAUDE] });

  app.setErrorHandler(tratarErro);

  app.get(
    ROTA_SAUDE,
    { logLevel: 'warn', schema: { response: { 200: RespostaSaude, 503: RespostaSaude } } },
    async (_requisicao, resposta) => {
      const relatorio = await dependencias.consultarSaude.executar();
      return resposta.code(relatorio.status === 'ok' ? 200 : 503).send(relatorio);
    },
  );

  app.get(
    '/auditoria',
    {
      schema: {
        querystring: FiltroAuditoria,
        response: { 200: RespostaAuditoria, 400: RespostaErro },
      },
    },
    async (requisicao) => ({
      entradas: await dependencias.auditoria.listar(requisicao.query.limite),
    }),
  );

  return app;
}
