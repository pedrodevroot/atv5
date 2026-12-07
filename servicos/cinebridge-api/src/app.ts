import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify, { LogController, type FastifyBaseLogger } from 'fastify';
import { tratarErro } from './api/erros/tratador-erros.js';
import { rotasConvitesECatalogo } from './api/routes/convites.routes.js';
import { rotasIntegracoes } from './api/routes/integracoes.routes.js';
import { rotasTiposEModelos } from './api/routes/modelos.routes.js';
import { rotasProjetos } from './api/routes/projetos.routes.js';
import { rotasSaude } from './api/routes/saude.routes.js';
import { RespostaErro } from './api/schemas/comum.schema.js';
import type { CasosDeUso } from './application/use-cases/casos-de-uso.js';
import type { ConsultarSaude } from './application/use-cases/consultar-saude.js';
import type { Metricas } from './infrastructure/observabilidade/metricas.js';
import { registrarMetricasHttp } from './infrastructure/observabilidade/metricas-http.js';
import { registrarRastreamentoHttp } from './infrastructure/observabilidade/rastreamento-http.js';

export interface DependenciasApi {
  consultarSaude: ConsultarSaude;
  casos: CasosDeUso;
}

export const ROTAS_SEM_OBSERVABILIDADE: readonly string[] = ['/health'];

export interface OpcoesApp {
  logger?: FastifyBaseLogger;
  metricas?: Metricas;
  obterTextoMetricas?: () => Promise<string>;
}

export const ID_REQUISICAO_ACEITO = /^[A-Za-z0-9._:-]{1,64}$/;

export function idDaRequisicao(requisicao: IncomingMessage): string {
  const informado = requisicao.headers['x-request-id'];
  return typeof informado === 'string' && ID_REQUISICAO_ACEITO.test(informado)
    ? informado
    : randomUUID();
}

export async function construirApp(dependencias: DependenciasApi, opcoes: OpcoesApp = {}) {
  const app = Fastify({
    ...(opcoes.logger ? { loggerInstance: opcoes.logger } : { logger: false }),
    logController: new LogController({ requestIdLogLabel: 'idRequisicao' }),
    requestIdHeader: false,
    genReqId: idDaRequisicao,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  }).withTypeProvider<TypeBoxTypeProvider>();

  registrarRastreamentoHttp(app, { rotasIgnoradas: ROTAS_SEM_OBSERVABILIDADE });
  if (opcoes.metricas) {
    registrarMetricasHttp(app, opcoes.metricas, {
      rotasIgnoradas: ROTAS_SEM_OBSERVABILIDADE,
      ...(opcoes.obterTextoMetricas ? { obterTexto: opcoes.obterTextoMetricas } : {}),
    });
  }

  app.addHook('onSend', async (requisicao, resposta) => {
    void resposta.header('x-request-id', requisicao.id);
  });
  app.setErrorHandler(tratarErro);
  app.addSchema(RespostaErro);

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'CineBridge - Recomendação e Orquestração de Equipes',
        description:
          'Microsserviço que recomenda e orquestra equipes audiovisuais usando Strategy, Template Method, Observer, Visitor, Prototype, Factory Method, Abstract Factory, Adapter, Composite e Decorator.',
        version: '1.0.0',
      },
      tags: [
        { name: 'projetos', description: 'Criação, recomendação e reavaliação' },
        { name: 'equipes', description: 'Aceite, rejeição, substituição e finalização' },
        { name: 'convites', description: 'Resposta dos profissionais' },
        { name: 'relatorios', description: 'Visitors e auditoria' },
        { name: 'catalogo', description: 'Estratégias e mensagens internas' },
        {
          name: 'tipos-e-modelos',
          description: 'Fábricas por tipo de projeto e modelos clonáveis',
        },
        { name: 'integracoes', description: 'Arquivos e pagamentos em provedores externos' },
        { name: 'saude', description: 'Estado do serviço' },
      ],
    },
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  await app.register(rotasSaude(dependencias.consultarSaude));
  await app.register(rotasProjetos(dependencias.casos));
  await app.register(rotasConvitesECatalogo(dependencias.casos));
  await app.register(rotasTiposEModelos(dependencias.casos));
  await app.register(rotasIntegracoes(dependencias.casos));

  return app;
}

export type App = Awaited<ReturnType<typeof construirApp>>;
