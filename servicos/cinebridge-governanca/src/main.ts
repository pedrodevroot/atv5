import { construirApp } from './app.js';
import { carregarArquivoEnv, carregarConfig } from './config.js';
import { criarContainer } from './container.js';
import { NOME_SERVICO, criarLogger } from './infrastructure/logging/logger.js';
import { iniciarRastreamento } from './infrastructure/observabilidade/rastreamento.js';

carregarArquivoEnv();
const config = carregarConfig();
const rastreamento = iniciarRastreamento({
  servico: NOME_SERVICO,
  endpointOtlp: config.rastreamento.endpointOtlp,
  amostragem: config.rastreamento.amostragem,
  ativo: config.rastreamento.ativo,
});
const logger = criarLogger(config);
const container = criarContainer(config, logger, { amostrador: rastreamento.amostrador });
const app = construirApp(
  {
    consultarSaude: container.consultarSaude,
    auditoria: container.auditoria,
    metricas: container.metricas,
  },
  { logger },
);

app.addHook('onClose', async () => {
  await container.encerrar();
  await rastreamento.encerrar();
});

await container.iniciar();
await app.listen({ host: config.servidor.host, port: config.servidor.porta });
logger.info(`${NOME_SERVICO} ouvindo na porta ${config.servidor.porta}`);

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sinal, () => {
    logger.info({ sinal }, 'Encerrando serviço');
    void app.close().then(() => process.exit(0));
  });
}
