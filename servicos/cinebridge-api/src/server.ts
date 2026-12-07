import cluster from 'node:cluster';
import { construirApp } from './app.js';
import { carregarArquivoEnv, carregarConfig } from './config/config.js';
import { criarContainer } from './container.js';
import { aquecerComNovasTentativas } from './infrastructure/agendamento/aquecimento-com-novas-tentativas.js';
import { agendarVarredura } from './infrastructure/agendamento/varredura-periodica.js';
import { NOME_SERVICO, criarLogger } from './infrastructure/logging/opcoes-logger.js';
import {
  criarObterTextoCluster,
  ligarColetaDoTrabalhador,
} from './infrastructure/metricas/agregador-cluster.js';
import { medirPrecisao } from './infrastructure/metricas/precisao-recomendacao.js';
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
const container = criarContainer(config, logger, { controleAmostragem: rastreamento.amostrador });
if (cluster.isWorker) {
  ligarColetaDoTrabalhador(process, container.metricas.registro);
}
const app = await construirApp(container, {
  logger,
  metricas: container.metricas,
  ...(cluster.isWorker
    ? { obterTextoMetricas: criarObterTextoCluster(process, container.metricas.registro) }
    : {}),
});

const varreduraConvites = agendarVarredura(
  () => container.casos.expirarConvites.executar({}),
  config.convites.varreduraMs,
  (erro) => {
    app.log.warn({ err: erro }, 'Falha ao expirar convites vencidos');
  },
);

void container.consumidorConfiguracao.iniciar();
void container.mensageria.iniciar();

const aquecimentoCadastro = aquecerComNovasTentativas(
  () => container.cadastroProfissionais.aquecer(),
  {
    aoFalhar: (tentativa, novaTentativaEmMs) => {
      app.log.info(
        { tentativa, novaTentativaEmMs },
        'Cadastro de profissionais ainda indisponível; nova consulta agendada',
      );
    },
    aoConcluir: (tentativas) => {
      app.log.info({ tentativas }, 'Cache do cadastro aquecido pela fila consulta-profissionais');
    },
  },
);

app.addHook('onClose', async () => {
  varreduraConvites.parar();
  aquecimentoCadastro.parar();
  await container.encerrar();
});

try {
  await container.conexao.garantir();
} catch (erro) {
  app.log.warn({ err: erro }, 'Banco indisponível na inicialização; serviço em modo degradado');
  container.conexao.reconectarEmSegundoPlano({
    aoConectar: () => {
      app.log.info('Conexão com o banco restabelecida');
      return Promise.resolve(true);
    },
  });
}

await app.listen({ host: config.servidor.host, port: config.servidor.porta });

const tomada = cluster.worker?.id ?? 1;
app.log.info({ cena: 1, tomada }, `🎬 Cena 1, tomada ${tomada}: CineBridge no ar!`);

if (
  tomada === 1 &&
  config.precisao.amostraProfissionais > 0 &&
  config.precisao.amostraProjetos > 0
) {
  setImmediate(() => {
    try {
      const { duracaoMs } = medirPrecisao(container.medidorPrecisao, {
        estrategias: container.registroEstrategias,
        fabricas: container.registroFabricas,
        amostraProfissionais: config.precisao.amostraProfissionais,
        amostraProjetos: config.precisao.amostraProjetos,
      });
      app.log.info({ duracaoMs: Math.round(duracaoMs) }, 'Precisão das estratégias calculada');
    } catch (erro) {
      app.log.warn({ err: erro }, 'Não foi possível calcular a precisão das estratégias');
    }
  });
}

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sinal, () => {
    app.log.info({ sinal }, 'Encerrando serviço');
    void app
      .close()
      .then(() => rastreamento.encerrar())
      .then(() => process.exit(0));
  });
}
