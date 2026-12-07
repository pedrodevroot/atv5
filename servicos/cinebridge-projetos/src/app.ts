import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify, { LogController, type FastifyBaseLogger } from 'fastify';
import Type from 'typebox';
import { rotasProjetos } from './api/rotas.js';
import { tratarErro } from './api/tratador-erros.js';
import type { ConsultarSaude } from './application/consultar-saude.js';
import type { ConsultaProjetos } from './application/ports/repositorio-projetos.js';
import type { Metricas } from './infrastructure/observabilidade/metricas.js';
import { registrarMetricasHttp } from './infrastructure/observabilidade/metricas-http.js';
import { registrarRastreamentoHttp } from './infrastructure/observabilidade/rastreamento-http.js';

export interface DependenciasApi {
  consultarSaude: ConsultarSaude;
  consultaProjetos: ConsultaProjetos;
}

export const ROTAS_SEM_OBSERVABILIDADE: readonly string[] = ['/health'];

export interface OpcoesApp {
  logger?: FastifyBaseLogger;
  metricas?: Metricas;
}

const EstadoDependencia = Type.Union([Type.Literal('disponivel'), Type.Literal('indisponivel')]);

const RespostaSaude = Type.Object({
  status: Type.Union([Type.Literal('ok'), Type.Literal('degradado')]),
  timestamp: Type.String({ format: 'date-time' }),
  dependencias: Type.Record(Type.String(), EstadoDependencia),
});

export function construirApp(dependencias: DependenciasApi, opcoes: OpcoesApp = {}) {
  const app = Fastify({
    logController: new LogController({ requestIdLogLabel: 'idRequisicao' }),
    ...(opcoes.logger ? { loggerInstance: opcoes.logger } : { logger: false }),
  }).withTypeProvider<TypeBoxTypeProvider>();

  registrarRastreamentoHttp(app, { rotasIgnoradas: ROTAS_SEM_OBSERVABILIDADE });
  if (opcoes.metricas) {
    registrarMetricasHttp(app, opcoes.metricas, { rotasIgnoradas: ROTAS_SEM_OBSERVABILIDADE });
  }

  app.setErrorHandler(tratarErro);

  app.get(
    '/health',
    { logLevel: 'warn', schema: { response: { 200: RespostaSaude, 503: RespostaSaude } } },
    async (_requisicao, resposta) => {
      const relatorio = await dependencias.consultarSaude.executar();
      return resposta.code(relatorio.status === 'ok' ? 200 : 503).send(relatorio);
    },
  );

  void app.register(rotasProjetos(dependencias.consultaProjetos));

  return app;
}
