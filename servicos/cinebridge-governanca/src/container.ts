import { ColetorRecursos } from './application/coletor-recursos.js';
import { ConsultarSaude } from './application/consultar-saude.js';
import { MotorGovernanca } from './application/motor-governanca.js';
import type { AjusteAmostragem } from './application/ports/ajuste-amostragem.js';
import type { LoggerGovernanca } from './application/ports/logger-governanca.js';
import type { VerificadorDependencia } from './application/ports/verificador-dependencia.js';
import type { Config } from './config.js';
import { LacoPeriodico } from './infrastructure/agendamento/laco-periodico.js';
import { RegistroAuditoriaArquivo } from './infrastructure/auditoria/registro-auditoria-arquivo.js';
import {
  ClienteDocker,
  VerificadorDocker,
  type RequisitarDocker,
} from './infrastructure/docker/cliente-docker.js';
import { OrquestradorReplicasDocker } from './infrastructure/docker/orquestrador-replicas-docker.js';
import { RepositorioEstadoArquivo } from './infrastructure/estado/repositorio-estado-arquivo.js';
import { NOME_SERVICO } from './infrastructure/logging/logger.js';
import { ClienteLoki } from './infrastructure/loki/cliente-loki.js';
import { ConexaoRabbitMQ } from './infrastructure/mensageria/conexao-rabbitmq.js';
import { PublicadorConfiguracaoRabbitMQ } from './infrastructure/mensageria/publicador-configuracao-rabbitmq.js';
import { PublicadorConfirmado } from './infrastructure/mensageria/publicador-confirmado.js';
import { VerificadorRabbitMQ } from './infrastructure/mensageria/verificador-rabbitmq.js';
import { MetricasGovernanca } from './infrastructure/metricas/metricas-governanca.js';
import { criarInstrumentacaoMensageria } from './infrastructure/observabilidade/instrumentacao-mensageria.js';
import { criarMetricas, type Metricas } from './infrastructure/observabilidade/metricas.js';
import {
  ClientePrometheus,
  VerificadorPrometheus,
  type FuncaoFetch,
} from './infrastructure/prometheus/cliente-prometheus.js';
import { RastreadorAcoesOtel } from './infrastructure/rastreamento/rastreador-acoes-otel.js';
import { FonteRecursosVolumesMontados } from './infrastructure/volumes/fonte-volumes-montados.js';

export interface OpcoesContainer {
  readonly amostrador?: AjusteAmostragem;
  readonly metricas?: Metricas;
  readonly fetch?: FuncaoFetch;
  readonly requisitarDocker?: RequisitarDocker;
}

const SEM_AJUSTE: AjusteAmostragem = { definirRazao: () => undefined };

export function criarContainer(
  config: Config,
  logger: LoggerGovernanca,
  opcoes: OpcoesContainer = {},
) {
  const metricas = opcoes.metricas ?? criarMetricas({ servico: NOME_SERVICO });
  const metricasGovernanca = new MetricasGovernanca(metricas);

  const conexaoRabbitMQ = new ConexaoRabbitMQ(
    { ...config.rabbitmq, nomeConexao: NOME_SERVICO },
    logger,
    { intervaloReconexaoMs: config.rabbitmq.reconexaoMs },
  );
  const publicador = new PublicadorConfirmado(conexaoRabbitMQ, logger, {
    instrumentacao: criarInstrumentacaoMensageria(metricas),
  });
  const publicadorConfiguracao = new PublicadorConfiguracaoRabbitMQ(publicador);

  const clientePrometheus = new ClientePrometheus({
    url: config.prometheus.url,
    ...(opcoes.fetch === undefined ? {} : { fetch: opcoes.fetch }),
  });
  const clienteLoki = new ClienteLoki({
    url: config.loki.url,
    ...(opcoes.fetch === undefined ? {} : { fetch: opcoes.fetch }),
  });
  const clienteDocker = new ClienteDocker({
    socket: config.docker.socket,
    ...(opcoes.requisitarDocker === undefined ? {} : { requisitar: opcoes.requisitarDocker }),
  });
  const orquestrador = new OrquestradorReplicasDocker(clienteDocker, config.docker.rede, logger);

  const auditoria = new RegistroAuditoriaArquivo(config.governanca.diretorioDados);
  const repositorioEstado = new RepositorioEstadoArquivo(config.governanca.diretorioDados);

  const motor = new MotorGovernanca(
    {
      consulta: clientePrometheus,
      publicador: publicadorConfiguracao,
      orquestrador,
      rotacaoLogs: clienteLoki,
      auditoria,
      repositorio: repositorioEstado,
      medidores: metricasGovernanca,
      rastreador: new RastreadorAcoesOtel(),
      amostragem: opcoes.amostrador ?? SEM_AJUSTE,
      logger,
    },
    config.regras,
  );
  const fonteRecursos = new FonteRecursosVolumesMontados(
    clienteDocker,
    config.governanca.diretorioVolumes,
  );
  const coletor = new ColetorRecursos(
    fonteRecursos,
    metricasGovernanca,
    config.docker.rede,
    logger,
  );

  const verificadores: VerificadorDependencia[] = [
    new VerificadorRabbitMQ(conexaoRabbitMQ),
    new VerificadorPrometheus(clientePrometheus),
    new VerificadorDocker(clienteDocker),
  ];
  const consultarSaude = new ConsultarSaude(verificadores);

  const lacos = [
    new LacoPeriodico(
      'coleta-containers',
      config.governanca.intervaloColetaDockerMs,
      () => coletor.coletarContainers(),
      logger,
    ),
    new LacoPeriodico(
      'coleta-volumes',
      config.governanca.intervaloColetaVolumesMs,
      () => coletor.coletarVolumes(),
      logger,
    ),
    new LacoPeriodico(
      'avaliacao-regras',
      config.governanca.intervaloAvaliacaoMs,
      () => motor.executarCiclo(),
      logger,
    ),
  ];

  let encerramento: Promise<void> | undefined;

  return {
    metricas,
    metricasGovernanca,
    conexaoRabbitMQ,
    publicador,
    clientePrometheus,
    clienteLoki,
    clienteDocker,
    fonteRecursos,
    orquestrador,
    auditoria,
    repositorioEstado,
    motor,
    coletor,
    verificadores,
    consultarSaude,
    lacos,
    iniciar: async () => {
      void conexaoRabbitMQ.iniciar();
      await motor.carregar();
      await motor.adotarReplicas();
      await motor.publicarNaSubida();
      for (const laco of lacos) {
        laco.iniciar();
      }
    },
    encerrar: () => {
      encerramento ??= (async () => {
        await Promise.all(lacos.map((laco) => laco.parar()));
        try {
          await motor.encerrarReplicas();
        } catch (erro) {
          logger.error({ err: erro }, 'Não foi possível remover as réplicas no encerramento');
        }
        await conexaoRabbitMQ.encerrar();
      })();
      return encerramento;
    },
  };
}

export type Container = ReturnType<typeof criarContainer>;
