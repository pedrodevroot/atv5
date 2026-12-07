import { describe, expect, it } from 'vitest';
import {
  ErroDocker,
  type InspecaoContainer,
  type ResumoContainer,
} from '../../../../src/infrastructure/docker/cliente-docker.js';
import {
  OrquestradorReplicasDocker,
  corpoReplica,
  menorNumeroLivre,
  nomeReplica,
  type ApiDockerReplicas,
} from '../../../../src/infrastructure/docker/orquestrador-replicas-docker.js';

const INSPECAO: InspecaoContainer = {
  Id: 'orig',
  Name: '/cinebridge-projetos',
  Config: {
    Image: 'cinebridge/projetos:atv5',
    Env: ['NODE_ENV=production', 'HOSTNAME=abc123', 'PORT=3002'],
    Healthcheck: { Test: ['CMD', 'curl', '-f', 'http://localhost:3002/health'] },
    ExposedPorts: { '3002/tcp': {} },
  },
  HostConfig: {
    RestartPolicy: { Name: 'unless-stopped', MaximumRetryCount: 0 },
    LogConfig: { Type: 'loki', Config: { 'loki-url': 'http://localhost:3100/loki/api/v1/push' } },
  },
};

class DockerFalso implements ApiDockerReplicas {
  replicas: ResumoContainer[] = [];
  readonly operacoes: string[] = [];
  criados: { nome: string; corpo: object }[] = [];
  falharInicio = false;
  ausentes = new Set<string>();
  falharRemocao = false;

  async listarReplicas(): Promise<ResumoContainer[]> {
    return this.replicas;
  }
  async inspecionar(nome: string): Promise<InspecaoContainer> {
    this.operacoes.push(`inspecionar ${nome}`);
    return INSPECAO;
  }
  async criar(nome: string, corpo: object): Promise<string> {
    this.criados.push({ nome, corpo });
    this.operacoes.push(`criar ${nome}`);
    return `id-${nome}`;
  }
  async iniciar(id: string): Promise<void> {
    this.operacoes.push(`iniciar ${id}`);
    if (this.falharInicio) {
      throw new ErroDocker(500, 'falha ao iniciar');
    }
  }
  async parar(id: string): Promise<void> {
    this.operacoes.push(`parar ${id}`);
    if (this.ausentes.has(id)) {
      throw new ErroDocker(404, 'no such container');
    }
  }
  async remover(id: string): Promise<void> {
    this.operacoes.push(`remover ${id}`);
    if (this.falharRemocao) {
      throw new ErroDocker(500, 'falha ao remover');
    }
  }
}

function replica(nome: string, servico: string, estado = 'running'): ResumoContainer {
  return {
    Id: `id-${nome}`,
    Names: [`/${nome}`],
    Labels: { 'cinebridge.governanca.replica': 'true', 'cinebridge.servico': servico },
    State: estado,
  };
}

function montar() {
  const docker = new DockerFalso();
  const logs: string[] = [];
  const orquestrador = new OrquestradorReplicasDocker(docker, 'cinebridge-net', {
    info: (_dados, mensagem) => logs.push(mensagem),
    warn: (_dados, mensagem) => logs.push(mensagem),
  });
  return { docker, orquestrador, logs };
}

describe('nomes das réplicas', () => {
  it('usa o menor número livre', () => {
    expect(nomeReplica('cinebridge-api', 2)).toBe('cinebridge-api-replica-2');
    expect(menorNumeroLivre('cinebridge-api', [])).toBe(1);
    expect(
      menorNumeroLivre('cinebridge-api', ['cinebridge-api-replica-1', 'cinebridge-api-replica-3']),
    ).toBe(2);
  });
});

describe('corpoReplica', () => {
  it('copia imagem, ambiente, healthcheck e logging sem portas nem rótulos do Compose', () => {
    expect(corpoReplica(INSPECAO, 'cinebridge-projetos', 'cinebridge-net')).toEqual({
      Image: 'cinebridge/projetos:atv5',
      Env: ['NODE_ENV=production', 'PORT=3002'],
      Healthcheck: INSPECAO.Config?.Healthcheck,
      ExposedPorts: { '3002/tcp': {} },
      Labels: {
        'cinebridge.governanca.replica': 'true',
        'cinebridge.servico': 'cinebridge-projetos',
      },
      HostConfig: {
        RestartPolicy: { Name: 'unless-stopped', MaximumRetryCount: 0 },
        LogConfig: INSPECAO.HostConfig?.LogConfig,
        NetworkMode: 'cinebridge-net',
      },
      NetworkingConfig: {
        EndpointsConfig: { 'cinebridge-net': { Aliases: ['cinebridge-projetos'] } },
      },
    });
  });

  it('omite o que o original não tem', () => {
    expect(
      corpoReplica({ Id: 'x', Config: { ExposedPorts: null, Env: null } }, 's', 'rede'),
    ).toEqual({
      Image: undefined,
      Env: [],
      Labels: { 'cinebridge.governanca.replica': 'true', 'cinebridge.servico': 's' },
      HostConfig: { NetworkMode: 'rede' },
      NetworkingConfig: { EndpointsConfig: { rede: { Aliases: ['s'] } } },
    });
    expect(corpoReplica({ Id: 'x' }, 's', 'rede')).toMatchObject({ Env: [] });
  });
});

describe('OrquestradorReplicasDocker', () => {
  it('lista as réplicas com serviço e estado', async () => {
    const { docker, orquestrador } = montar();
    docker.replicas = [
      replica('cinebridge-api-replica-1', 'cinebridge-api'),
      { Id: 'z', State: 'exited' },
    ];
    await expect(orquestrador.listar()).resolves.toEqual([
      {
        id: 'id-cinebridge-api-replica-1',
        nome: 'cinebridge-api-replica-1',
        servico: 'cinebridge-api',
        ativa: true,
      },
      { id: 'z', nome: 'z', servico: '', ativa: false },
    ]);
  });

  it('cria a réplica a partir do original e inicia', async () => {
    const { docker, orquestrador } = montar();
    docker.replicas = [replica('cinebridge-projetos-replica-1', 'cinebridge-projetos')];
    await expect(orquestrador.criar('cinebridge-projetos')).resolves.toEqual({
      id: 'id-cinebridge-projetos-replica-2',
      nome: 'cinebridge-projetos-replica-2',
      servico: 'cinebridge-projetos',
      ativa: true,
    });
    expect(docker.operacoes).toEqual([
      'inspecionar cinebridge-projetos',
      'criar cinebridge-projetos-replica-2',
      'iniciar id-cinebridge-projetos-replica-2',
    ]);
    expect(docker.criados[0]?.corpo).not.toHaveProperty('HostConfig.PortBindings');
  });

  it('remove o container criado se não conseguir iniciar', async () => {
    const { docker, orquestrador } = montar();
    docker.falharInicio = true;
    docker.falharRemocao = true;
    await expect(orquestrador.criar('cinebridge-api')).rejects.toThrow('falha ao iniciar');
    expect(docker.operacoes).toContain('remover id-cinebridge-api-replica-1');
  });

  it('remove todas as réplicas de um serviço (stop e delete)', async () => {
    const { docker, orquestrador } = montar();
    docker.replicas = [
      replica('cinebridge-api-replica-1', 'cinebridge-api'),
      replica('cinebridge-api-replica-2', 'cinebridge-api', 'exited'),
      replica('cinebridge-projetos-replica-1', 'cinebridge-projetos'),
    ];
    await expect(orquestrador.removerTodas('cinebridge-api')).resolves.toEqual([
      'cinebridge-api-replica-1',
      'cinebridge-api-replica-2',
    ]);
    expect(docker.operacoes).toEqual([
      'parar id-cinebridge-api-replica-1',
      'remover id-cinebridge-api-replica-1',
      'remover id-cinebridge-api-replica-2',
    ]);
  });

  it('ignora réplica que já sumiu, mas propaga outros erros', async () => {
    const { docker, orquestrador } = montar();
    docker.replicas = [replica('cinebridge-api-replica-1', 'cinebridge-api')];
    docker.ausentes.add('id-cinebridge-api-replica-1');
    await expect(orquestrador.encerrarTodas()).resolves.toEqual(['cinebridge-api-replica-1']);
    docker.falharRemocao = true;
    await expect(orquestrador.encerrarTodas()).rejects.toThrow('falha ao remover');
  });

  it('na adoção remove as paradas e devolve as ativas', async () => {
    const { docker, orquestrador } = montar();
    docker.replicas = [
      replica('cinebridge-api-replica-1', 'cinebridge-api'),
      replica('cinebridge-api-replica-2', 'cinebridge-api', 'exited'),
    ];
    const ativas = await orquestrador.adotar();
    expect(ativas.map((item) => item.nome)).toEqual(['cinebridge-api-replica-1']);
    expect(docker.operacoes).toEqual(['remover id-cinebridge-api-replica-2']);
  });
});
