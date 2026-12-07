import { describe, expect, it } from 'vitest';
import { MetricasGovernanca } from '../../../../src/infrastructure/metricas/metricas-governanca.js';
import { criarMetricas } from '../../../../src/infrastructure/observabilidade/metricas.js';

function montar() {
  const metricas = criarMetricas({ servico: 'cinebridge-governanca' });
  return { metricas, governanca: new MetricasGovernanca(metricas) };
}

describe('MetricasGovernanca', () => {
  it('expõe as métricas do catálogo com o serviço do container no rótulo servico', async () => {
    const { metricas, governanca } = montar();
    governanca.definirCpu('cinebridge-api-replica-1', 'cinebridge-api', 75.5);
    governanca.definirMemoria('cinebridge-api-replica-1', 'cinebridge-api', 1_024);
    governanca.definirVolume('cinebridge-loki-dados', 2_048);
    governanca.contarAvaliacao('cache-recomendacoes', 'sem_dados');
    governanca.contarAcao('cache-recomendacoes', 'aumentar-ttl-cache');
    governanca.definirReplicas('cinebridge-api', 1);
    governanca.definirRevisao(3);

    const texto = await metricas.registro.metrics();
    expect(texto).toContain(
      'cinebridge_container_cpu_percentual{container="cinebridge-api-replica-1",servico="cinebridge-api"} 75.5',
    );
    expect(texto).toContain(
      'cinebridge_container_memoria_bytes{container="cinebridge-api-replica-1",servico="cinebridge-api"} 1024',
    );
    expect(texto).toMatch(/cinebridge_volume_dados_bytes\{volume="cinebridge-loki-dados".*\} 2048/);
    expect(texto).toMatch(
      /cinebridge_governanca_avaliacoes_total\{regra="cache-recomendacoes",resultado="sem_dados".*\} 1/,
    );
    expect(texto).toMatch(
      /cinebridge_governanca_acoes_total\{regra="cache-recomendacoes",acao="aumentar-ttl-cache".*\} 1/,
    );
    expect(texto).toContain('cinebridge_governanca_replicas{servico="cinebridge-api"} 1');
    expect(texto).toMatch(
      /cinebridge_governanca_configuracao_revisao\{servico="cinebridge-governanca"\} 3/,
    );
  });

  it('remove as séries de containers e volumes que sumiram', async () => {
    const { metricas, governanca } = montar();
    governanca.definirCpu('c', 's', 1);
    governanca.definirMemoria('c', 's', 1);
    governanca.definirVolume('v', 1);
    governanca.removerContainer('c', 's');
    governanca.removerVolume('v');
    const texto = await metricas.registro.metrics();
    expect(texto).not.toContain('container="c"');
    expect(texto).not.toContain('volume="v"');
  });
});
