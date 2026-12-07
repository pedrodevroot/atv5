import { describe, expect, it } from 'vitest';
import {
  BUCKETS_DURACAO_SEGUNDOS,
  METRICA_HTTP_DURACAO,
  METRICA_HTTP_REQUISICOES,
  METRICA_HTTP_TAMANHO_REQUISICAO,
  METRICA_HTTP_TAMANHO_RESPOSTA,
  METRICA_MENSAGEM_PROCESSAMENTO,
  METRICA_MENSAGENS_CONSUMIDAS,
  METRICA_MENSAGENS_PUBLICADAS,
  criarMetricas,
} from '../../../../src/infrastructure/observabilidade/metricas.js';

describe('criarMetricas', () => {
  it('registra as famílias do catálogo e as métricas padrão do Node com o rótulo servico', async () => {
    const metricas = criarMetricas({ servico: 'cinebridge-projetos' });
    metricas.httpRequisicoes.inc({ metodo: 'GET', rota: '/x', status: '200' });
    metricas.mensagensPublicadas.inc({ destino: 'fila', tipo: 'T', resultado: 'confirmada' });

    const texto = await metricas.registro.metrics();

    for (const nome of [
      METRICA_HTTP_REQUISICOES,
      METRICA_HTTP_DURACAO,
      METRICA_HTTP_TAMANHO_REQUISICAO,
      METRICA_HTTP_TAMANHO_RESPOSTA,
      METRICA_MENSAGENS_PUBLICADAS,
      METRICA_MENSAGENS_CONSUMIDAS,
      METRICA_MENSAGEM_PROCESSAMENTO,
      'nodejs_heap_size_used_bytes',
      'nodejs_heap_size_total_bytes',
      'process_cpu_seconds_total',
    ]) {
      expect(texto).toContain(`# TYPE ${nome} `);
    }
    expect(texto).toMatch(
      /cinebridge_http_requisicoes_total\{(?=[^}]*metodo="GET")(?=[^}]*rota="\/x")(?=[^}]*servico="cinebridge-projetos")[^}]*\} 1/,
    );
    expect(texto).toMatch(/nodejs_heap_size_used_bytes\{servico="cinebridge-projetos"\} \d+/);
    expect(metricas.servico).toBe('cinebridge-projetos');
  });

  it('usa os buckets de duração do catálogo', async () => {
    const metricas = criarMetricas({ servico: 'cinebridge-teste' });
    metricas.mensagemProcessamento.observe({ fila: 'f' }, 0.2);

    const texto = await metricas.registro.metrics();

    for (const limite of BUCKETS_DURACAO_SEGUNDOS) {
      expect(texto).toContain(`${METRICA_MENSAGEM_PROCESSAMENTO}_bucket{le="${limite}",`);
    }
  });

  it('mantém registros independentes entre instâncias', async () => {
    const primeira = criarMetricas({ servico: 'a' });
    const segunda = criarMetricas({ servico: 'b' });
    primeira.mensagensConsumidas.inc({ fila: 'f', resultado: 'ack' });

    expect(await segunda.registro.metrics()).not.toContain(
      'cinebridge_mensagens_consumidas_total{fila="f"',
    );
  });
});
