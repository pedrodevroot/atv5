import { Counter, Gauge } from 'prom-client';
import type { MedidoresRecursos } from '../../application/ports/fonte-recursos.js';
import type { MedidoresGovernanca } from '../../application/ports/medidores-governanca.js';
import type { Acao, ResultadoAvaliacao } from '../../domain/regras/decisao.js';
import type { Metricas } from '../observabilidade/metricas.js';

export const METRICA_CPU_CONTAINER = 'cinebridge_container_cpu_percentual';
export const METRICA_MEMORIA_CONTAINER = 'cinebridge_container_memoria_bytes';
export const METRICA_VOLUME_DADOS = 'cinebridge_volume_dados_bytes';
export const METRICA_AVALIACOES = 'cinebridge_governanca_avaliacoes_total';
export const METRICA_ACOES = 'cinebridge_governanca_acoes_total';
export const METRICA_REPLICAS = 'cinebridge_governanca_replicas';
export const METRICA_REVISAO = 'cinebridge_governanca_configuracao_revisao';

export class MetricasGovernanca implements MedidoresRecursos, MedidoresGovernanca {
  readonly cpu: Gauge<'container' | 'servico'>;
  readonly memoria: Gauge<'container' | 'servico'>;
  readonly volume: Gauge<'volume'>;
  readonly avaliacoes: Counter<'regra' | 'resultado'>;
  readonly acoes: Counter<'regra' | 'acao'>;
  readonly replicas: Gauge<'servico'>;
  readonly revisao: Gauge;

  constructor(metricas: Metricas) {
    const registers = [metricas.registro];
    this.cpu = new Gauge({
      name: METRICA_CPU_CONTAINER,
      help: 'Uso de CPU por container da cinebridge-net, em % (100 = um núcleo), como no docker stats',
      labelNames: ['container', 'servico'],
      registers,
    });
    this.memoria = new Gauge({
      name: METRICA_MEMORIA_CONTAINER,
      help: 'Memória usada por container da cinebridge-net em bytes (uso menos inactive_file)',
      labelNames: ['container', 'servico'],
      registers,
    });
    this.volume = new Gauge({
      name: METRICA_VOLUME_DADOS,
      help: 'Tamanho dos volumes cinebridge-* em bytes (ocupados em disco se montados; senão /system/df)',
      labelNames: ['volume'],
      registers,
    });
    this.avaliacoes = new Counter({
      name: METRICA_AVALIACOES,
      help: 'Avaliações das regras da governança, por regra e resultado',
      labelNames: ['regra', 'resultado'],
      registers,
    });
    this.acoes = new Counter({
      name: METRICA_ACOES,
      help: 'Ações executadas pela governança, por regra e ação',
      labelNames: ['regra', 'acao'],
      registers,
    });
    this.replicas = new Gauge({
      name: METRICA_REPLICAS,
      help: 'Réplicas ativas criadas pela governança, por serviço',
      labelNames: ['servico'],
      registers,
    });
    this.revisao = new Gauge({
      name: METRICA_REVISAO,
      help: 'Revisão desejada da configuração dinâmica (estado persistido da governança)',
      registers,
    });
  }

  definirCpu(container: string, servico: string, percentual: number): void {
    this.cpu.set({ container, servico }, percentual);
  }

  definirMemoria(container: string, servico: string, bytes: number): void {
    this.memoria.set({ container, servico }, bytes);
  }

  removerContainer(container: string, servico: string): void {
    this.cpu.remove({ container, servico });
    this.memoria.remove({ container, servico });
  }

  definirVolume(volume: string, bytes: number): void {
    this.volume.set({ volume }, bytes);
  }

  removerVolume(volume: string): void {
    this.volume.remove({ volume });
  }

  contarAvaliacao(regra: string, resultado: ResultadoAvaliacao): void {
    this.avaliacoes.inc({ regra, resultado });
  }

  contarAcao(regra: string, acao: Acao): void {
    this.acoes.inc({ regra, acao });
  }

  definirReplicas(servico: string, quantidade: number): void {
    this.replicas.set({ servico }, quantidade);
  }

  definirRevisao(revisao: number): void {
    this.revisao.set(revisao);
  }
}
