import type {
  OrquestradorReplicas,
  ReplicaServico,
} from '../../application/ports/orquestrador-replicas.js';
import {
  ErroDocker,
  ROTULO_REPLICA,
  nomeContainer,
  type ClienteDocker,
  type InspecaoContainer,
  type ResumoContainer,
} from './cliente-docker.js';

export const ROTULO_SERVICO = 'cinebridge.servico';
export const ESTADO_EM_EXECUCAO = 'running';

export type ApiDockerReplicas = Pick<
  ClienteDocker,
  'listarReplicas' | 'inspecionar' | 'criar' | 'iniciar' | 'parar' | 'remover'
>;

export interface LoggerOrquestrador {
  info(dados: object, mensagem: string): void;
  warn(dados: object, mensagem: string): void;
}

export function nomeReplica(servico: string, numero: number): string {
  return `${servico}-replica-${numero}`;
}

export function menorNumeroLivre(servico: string, nomes: readonly string[]): number {
  const ocupados = new Set(nomes);
  let numero = 1;
  while (ocupados.has(nomeReplica(servico, numero))) {
    numero += 1;
  }
  return numero;
}

export function corpoReplica(
  original: InspecaoContainer,
  servico: string,
  rede: string,
): Record<string, unknown> {
  const config = original.Config ?? {};
  const hostConfig = original.HostConfig ?? {};
  return {
    Image: config.Image,
    Env: (config.Env ?? []).filter((variavel) => !variavel.startsWith('HOSTNAME=')),
    ...(config.Healthcheck === undefined ? {} : { Healthcheck: config.Healthcheck }),
    ...(config.ExposedPorts === undefined || config.ExposedPorts === null
      ? {}
      : { ExposedPorts: config.ExposedPorts }),
    Labels: { [ROTULO_REPLICA]: 'true', [ROTULO_SERVICO]: servico },
    HostConfig: {
      ...(hostConfig.RestartPolicy === undefined
        ? {}
        : { RestartPolicy: hostConfig.RestartPolicy }),
      ...(hostConfig.LogConfig === undefined ? {} : { LogConfig: hostConfig.LogConfig }),
      NetworkMode: rede,
    },
    NetworkingConfig: {
      EndpointsConfig: { [rede]: { Aliases: [servico] } },
    },
  };
}

function paraReplica(resumo: ResumoContainer): ReplicaServico {
  return {
    id: resumo.Id,
    nome: nomeContainer(resumo),
    servico: resumo.Labels?.[ROTULO_SERVICO] ?? '',
    ativa: resumo.State === ESTADO_EM_EXECUCAO,
  };
}

export class OrquestradorReplicasDocker implements OrquestradorReplicas {
  constructor(
    private readonly docker: ApiDockerReplicas,
    private readonly rede: string,
    private readonly logger: LoggerOrquestrador,
  ) {}

  async listar(): Promise<ReplicaServico[]> {
    return (await this.docker.listarReplicas()).map(paraReplica);
  }

  async criar(servico: string): Promise<ReplicaServico> {
    const [original, existentes] = await Promise.all([
      this.docker.inspecionar(servico),
      this.listar(),
    ]);
    const nome = nomeReplica(
      servico,
      menorNumeroLivre(
        servico,
        existentes.map((replica) => replica.nome),
      ),
    );
    const id = await this.docker.criar(nome, corpoReplica(original, servico, this.rede));
    try {
      await this.docker.iniciar(id);
    } catch (erro) {
      await this.docker.remover(id).catch(() => undefined);
      throw erro;
    }
    this.logger.info(
      { servicoAlvo: servico, replica: nome },
      `Réplica ${nome} iniciada na rede ${this.rede}`,
    );
    return { id, nome, servico, ativa: true };
  }

  async removerTodas(servico: string): Promise<string[]> {
    const replicas = (await this.listar()).filter((replica) => replica.servico === servico);
    return this.remover(replicas);
  }

  async adotar(): Promise<ReplicaServico[]> {
    const replicas = await this.listar();
    await this.remover(replicas.filter((replica) => !replica.ativa));
    return replicas.filter((replica) => replica.ativa);
  }

  async encerrarTodas(): Promise<string[]> {
    return this.remover(await this.listar());
  }

  private async remover(replicas: readonly ReplicaServico[]): Promise<string[]> {
    const removidas: string[] = [];
    for (const replica of replicas) {
      if (replica.ativa) {
        await this.ignorarAusente(() => this.docker.parar(replica.id));
      }
      await this.ignorarAusente(() => this.docker.remover(replica.id));
      removidas.push(replica.nome);
      this.logger.info(
        { servicoAlvo: replica.servico, replica: replica.nome },
        `Réplica ${replica.nome} removida`,
      );
    }
    return removidas;
  }

  private async ignorarAusente(operacao: () => Promise<void>): Promise<void> {
    try {
      await operacao();
    } catch (erro) {
      if (erro instanceof ErroDocker && erro.status === 404) {
        return;
      }
      throw erro;
    }
  }
}
