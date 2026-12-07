import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ErroConfiguracao,
  carregarArquivoEnv,
  carregarConfig,
  separarLista,
  socketDockerPadrao,
} from '../../src/config.js';

describe('carregarConfig', () => {
  it('aplica os padrões do plano', () => {
    const config = carregarConfig({}, 'linux');
    expect(config).toMatchObject({
      ambiente: 'development',
      servidor: { host: '0.0.0.0', porta: 3004 },
      log: { nivel: 'info' },
      rabbitmq: { host: 'localhost', porta: 5672, usuario: 'guest', vhost: '/', reconexaoMs: 2000 },
      prometheus: { url: 'http://localhost:9090' },
      loki: { url: 'http://localhost:3100' },
      docker: { socket: '/var/run/docker.sock', rede: 'cinebridge-net' },
      rastreamento: { endpointOtlp: 'http://localhost:4318', ativo: true, amostragem: 1 },
      governanca: {
        diretorioDados: '/dados',
        diretorioVolumes: '/volumes',
        intervaloAvaliacaoMs: 30_000,
        intervaloColetaDockerMs: 15_000,
        intervaloColetaVolumesMs: 300_000,
      },
    });
    expect(config.regras).toEqual({
      latencia: {
        limiteS: 2,
        janela: '5m',
        passo: '15s',
        filtroEstrategia: 'recomendador-.+',
        estrategiaRapida: 'regras-orcamento',
      },
      cache: {
        acertoMinimo: 0.3,
        acertoMaximo: 0.8,
        janela: '5m',
        consultasMinimas: 20,
        intervaloMinimoMs: 300_000,
        ttlMinimoMs: 5_000,
        ttlMaximoMs: 600_000,
        maximoLimite: 5_000,
      },
      escala: {
        cpuAltaPercentual: 70,
        cpuAltaJanela: '10m',
        cpuBaixaPercentual: 30,
        cpuBaixaJanela: '10m',
        passo: '30s',
        replicasMaximas: 2,
        intervaloMinimoMs: 600_000,
        servicos: [
          'cinebridge-api',
          'cinebridge-profissionais',
          'cinebridge-projetos',
          'cinebridge-notificacoes',
        ],
      },
      volumes: {
        janela: '1h',
        intervaloMinimoMs: 3_600_000,
        logsCrescimentoBytes: 268_435_456,
        logsReter: '24h',
        logsSeletor: '{servico=~".+",servico!="cinebridge-governanca"}',
        tracesCrescimentoBytes: 268_435_456,
        tracesAmostragemMinima: 0.1,
      },
    });
  });

  it('converte os valores do ambiente (como o compose.demo.yml)', () => {
    const config = carregarConfig({
      NODE_ENV: 'production',
      PROMETHEUS_URL: 'http://cinebridge-prometheus:9090/',
      DOCKER_SOCKET: '/run/docker.sock',
      RASTREAMENTO_ATIVO: 'false',
      GOVERNANCA_INTERVALO_AVALIACAO_MS: '10000',
      REGRA_LATENCIA_LIMITE_S: '0.001',
      REGRA_LATENCIA_JANELA: '1m',
      REGRA_CPU_ALTA_PERCENTUAL: '5',
      REGRA_CPU_BAIXA_PERCENTUAL: '2',
      REGRA_ESCALA_SERVICOS: ' cinebridge-projetos , ,cinebridge-projetos',
      REGRA_LOGS_CRESCIMENTO_BYTES: '1',
      REGRA_LOGS_RETER: '1m',
      GOVERNANCA_DIRETORIO_VOLUMES: '/mnt/volumes',
      REGRA_LOGS_SELETOR: '{servico="cinebridge-api"}',
    });
    expect(config.ambiente).toBe('production');
    expect(config.prometheus.url).toBe('http://cinebridge-prometheus:9090');
    expect(config.docker.socket).toBe('/run/docker.sock');
    expect(config.rastreamento.ativo).toBe(false);
    expect(config.governanca.intervaloAvaliacaoMs).toBe(10_000);
    expect(config.regras.latencia).toMatchObject({ limiteS: 0.001, janela: '1m' });
    expect(config.regras.escala.servicos).toEqual(['cinebridge-projetos']);
    expect(config.governanca.diretorioVolumes).toBe('/mnt/volumes');
    expect(config.regras.volumes).toMatchObject({
      logsCrescimentoBytes: 1,
      logsReter: '1m',
      logsSeletor: '{servico="cinebridge-api"}',
    });
  });

  it('usa o pipe do Docker Desktop no Windows quando o socket não é informado', () => {
    expect(socketDockerPadrao('win32')).toBe('//./pipe/docker_engine');
    expect(socketDockerPadrao('linux')).toBe('/var/run/docker.sock');
    expect(carregarConfig({ DOCKER_SOCKET: '' }, 'win32').docker.socket).toBe(
      '//./pipe/docker_engine',
    );
    expect(socketDockerPadrao()).toBe(socketDockerPadrao(process.platform));
  });

  it.each([
    [{ PORT: 'abc' }, 'PORT'],
    [{ REGRA_LATENCIA_JANELA: '5 minutos' }, 'REGRA_LATENCIA_JANELA'],
    [{ RASTREAMENTO_AMOSTRAGEM: '2' }, 'RASTREAMENTO_AMOSTRAGEM'],
    [{ REGRA_CACHE_ACERTO_MINIMO: '0.9' }, 'REGRA_CACHE_ACERTO_MINIMO'],
    [{ REGRA_CACHE_TTL_MINIMO_MS: '700000' }, 'REGRA_CACHE_TTL_MINIMO_MS'],
    [{ REGRA_CPU_BAIXA_PERCENTUAL: '80' }, 'REGRA_CPU_BAIXA_PERCENTUAL'],
    [{ REGRA_ESCALA_SERVICOS: ' , ' }, 'REGRA_ESCALA_SERVICOS'],
  ])('recusa %j', (variaveis, chave) => {
    const erro = (() => {
      try {
        carregarConfig(variaveis);
      } catch (falha) {
        return falha;
      }
      return undefined;
    })();
    expect(erro).toBeInstanceOf(ErroConfiguracao);
    expect((erro as ErroConfiguracao).problemas.join(' ')).toContain(chave);
  });

  it('separa listas sem vazios nem repetidos', () => {
    expect(separarLista('a, b,,a ')).toEqual(['a', 'b']);
  });
});

describe('carregarArquivoEnv', () => {
  it('carrega o .env quando existe', async () => {
    const pasta = await mkdtemp(join(tmpdir(), 'cinebridge-governanca-env-'));
    try {
      const caminho = join(pasta, '.env');
      await writeFile(caminho, 'GOVERNANCA_TESTE_ENV=ok\n', 'utf8');
      expect(carregarArquivoEnv(caminho)).toBe(true);
      expect(process.env.GOVERNANCA_TESTE_ENV).toBe('ok');
      expect(carregarArquivoEnv(join(pasta, 'nao-existe'))).toBe(false);
    } finally {
      delete process.env.GOVERNANCA_TESTE_ENV;
      await rm(pasta, { recursive: true, force: true });
    }
  });
});
