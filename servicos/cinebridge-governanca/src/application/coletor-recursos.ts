import type {
  ContainerRede,
  EstatisticasContainer,
  FonteRecursos,
  MedidoresRecursos,
} from './ports/fonte-recursos.js';
import type { LoggerGovernanca } from './ports/logger-governanca.js';

export const ROTULO_SERVICO_COMPOSE = 'com.docker.compose.service';
export const ROTULO_SERVICO_REPLICA = 'cinebridge.servico';
export const PREFIXO_VOLUMES = 'cinebridge-';

interface AmostraCpu {
  readonly total: number;
  readonly sistema: number;
}

interface ContainerColetado {
  readonly nome: string;
  readonly servico: string;
}

export function servicoDoContainer(container: ContainerRede): string {
  return (
    container.rotulos[ROTULO_SERVICO_REPLICA] ??
    container.rotulos[ROTULO_SERVICO_COMPOSE] ??
    container.nome
  );
}

export function percentualCpu(
  anterior: AmostraCpu,
  atual: AmostraCpu,
  cpusOnline: number,
): number | undefined {
  const deltaTotal = atual.total - anterior.total;
  const deltaSistema = atual.sistema - anterior.sistema;
  if (deltaSistema <= 0 || deltaTotal < 0) {
    return undefined;
  }
  return (deltaTotal / deltaSistema) * cpusOnline * 100;
}

export function memoriaUsada(estatisticas: EstatisticasContainer): number | undefined {
  if (estatisticas.memoriaUso === undefined) {
    return undefined;
  }
  return Math.max(estatisticas.memoriaUso - (estatisticas.memoriaInativa ?? 0), 0);
}

export class ColetorRecursos {
  private readonly amostras = new Map<string, AmostraCpu>();
  private readonly coletados = new Map<string, ContainerColetado>();
  private readonly volumesColetados = new Set<string>();

  constructor(
    private readonly fonte: FonteRecursos,
    private readonly medidores: MedidoresRecursos,
    private readonly rede: string,
    private readonly logger: LoggerGovernanca,
  ) {}

  async coletarContainers(): Promise<void> {
    const containers = await this.fonte.listarContainers(this.rede);
    const presentes = new Set<string>();
    await Promise.all(
      containers.map(async (container) => {
        presentes.add(container.id);
        await this.coletarContainer(container);
      }),
    );
    for (const [id, coletado] of [...this.coletados]) {
      if (!presentes.has(id)) {
        this.esquecer(id, coletado);
      }
    }
  }

  async coletarVolumes(): Promise<void> {
    const volumes = (await this.fonte.volumes()).filter(
      (volume) => volume.nome.startsWith(PREFIXO_VOLUMES) && volume.tamanhoBytes >= 0,
    );
    const presentes = new Set(volumes.map((volume) => volume.nome));
    for (const volume of volumes) {
      this.medidores.definirVolume(volume.nome, volume.tamanhoBytes);
      this.volumesColetados.add(volume.nome);
    }
    for (const nome of [...this.volumesColetados]) {
      if (!presentes.has(nome)) {
        this.medidores.removerVolume(nome);
        this.volumesColetados.delete(nome);
      }
    }
  }

  private async coletarContainer(container: ContainerRede): Promise<void> {
    const servico = servicoDoContainer(container);
    const anterior = this.coletados.get(container.id);
    if (anterior !== undefined && anterior.servico !== servico) {
      this.esquecer(container.id, anterior);
    }
    let estatisticas: EstatisticasContainer;
    try {
      estatisticas = await this.fonte.estatisticas(container.id);
    } catch (erro) {
      this.logger.warn(
        { container: container.nome, err: erro },
        `Não foi possível ler as estatísticas de ${container.nome}`,
      );
      return;
    }
    this.coletados.set(container.id, { nome: container.nome, servico });

    const memoria = memoriaUsada(estatisticas);
    if (memoria !== undefined) {
      this.medidores.definirMemoria(container.nome, servico, memoria);
    }

    const { cpuTotal, cpuSistema } = estatisticas;
    if (cpuTotal === undefined || cpuSistema === undefined) {
      return;
    }
    const atual = { total: cpuTotal, sistema: cpuSistema };
    const amostraAnterior = this.amostras.get(container.id);
    this.amostras.set(container.id, atual);
    if (amostraAnterior === undefined) {
      return;
    }
    const percentual = percentualCpu(amostraAnterior, atual, estatisticas.cpusOnline ?? 1);
    if (percentual !== undefined) {
      this.medidores.definirCpu(container.nome, servico, percentual);
    }
  }

  private esquecer(id: string, coletado: ContainerColetado): void {
    this.medidores.removerContainer(coletado.nome, coletado.servico);
    this.coletados.delete(id);
    this.amostras.delete(id);
  }
}
