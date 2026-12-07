export interface ContainerRede {
  readonly id: string;
  readonly nome: string;
  readonly rotulos: Readonly<Record<string, string>>;
}

export interface EstatisticasContainer {
  readonly cpuTotal: number | undefined;
  readonly cpuSistema: number | undefined;
  readonly cpusOnline: number | undefined;
  readonly memoriaUso: number | undefined;
  readonly memoriaInativa: number | undefined;
}

export interface VolumeDados {
  readonly nome: string;
  readonly tamanhoBytes: number;
}

export interface FonteRecursos {
  listarContainers(rede: string): Promise<ContainerRede[]>;
  estatisticas(id: string): Promise<EstatisticasContainer>;
  volumes(): Promise<VolumeDados[]>;
}

export interface MedidoresRecursos {
  definirCpu(container: string, servico: string, percentual: number): void;
  definirMemoria(container: string, servico: string, bytes: number): void;
  removerContainer(container: string, servico: string): void;
  definirVolume(volume: string, bytes: number): void;
  removerVolume(volume: string): void;
}
