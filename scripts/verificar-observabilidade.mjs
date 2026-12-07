import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const env = process.env;
const PASTA_DASHBOARDS = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'observabilidade',
  'grafana',
  'dashboards',
);

const URLS = {
  api: env.API_URL ?? `http://localhost:${env.API_PORTA ?? 3000}`,
  profissionais: env.PROFISSIONAIS_URL ?? `http://localhost:${env.PROFISSIONAIS_PORTA ?? 3001}`,
  projetos: env.PROJETOS_URL ?? `http://localhost:${env.PROJETOS_PORTA ?? 3002}`,
  notificacoes: env.NOTIFICACOES_URL ?? `http://localhost:${env.NOTIFICACOES_PORTA ?? 3003}`,
  governanca: env.GOVERNANCA_URL ?? `http://localhost:${env.GOVERNANCA_PORTA ?? 3004}`,
  prometheus: env.PROMETHEUS_URL ?? `http://localhost:${env.PROMETHEUS_PORTA ?? 9090}`,
  loki: env.LOKI_URL ?? `http://localhost:${env.LOKI_PORTA ?? 3100}`,
  jaeger: env.JAEGER_URL ?? `http://localhost:${env.JAEGER_UI_PORTA ?? 16686}`,
  grafana: env.GRAFANA_URL ?? `http://localhost:${env.GRAFANA_PORTA ?? 3005}`,
};

const GRAFANA_AUTORIZACAO = `Basic ${Buffer.from(
  `${env.GRAFANA_USUARIO ?? 'admin'}:${env.GRAFANA_SENHA ?? 'admin'}`,
).toString('base64')}`;

const TEMPOS_MS = {
  saude: Number(env.VERIFICAR_TEMPO_SAUDE_MS ?? 240_000),
  requisicao: Number(env.VERIFICAR_TEMPO_REQUISICAO_MS ?? 120_000),
  consistencia: Number(env.VERIFICAR_TEMPO_CONSISTENCIA_MS ?? 90_000),
  intervalo: Number(env.VERIFICAR_INTERVALO_MS ?? 2_000),
  cacheQuente: Number(env.VERIFICAR_TEMPO_CACHE_MS ?? 180_000),
  intervaloCache: Number(env.VERIFICAR_INTERVALO_CACHE_MS ?? 3_000),
};

const SERVICOS = [
  ['cinebridge-api', 'api'],
  ['cinebridge-profissionais', 'profissionais'],
  ['cinebridge-projetos', 'projetos'],
  ['cinebridge-notificacoes', 'notificacoes'],
  ['cinebridge-governanca', 'governanca'],
];

const METRICAS_COMUNS = [
  'cinebridge_http_requisicoes_total',
  'cinebridge_http_requisicao_duracao_segundos_bucket',
  'cinebridge_http_requisicao_tamanho_bytes_bucket',
  'cinebridge_http_resposta_tamanho_bytes_bucket',
  'nodejs_heap_size_used_bytes',
  'process_cpu_seconds_total',
];

const METRICAS_DOMINIO = {
  api: [
    'cinebridge_recomendacao_duracao_segundos_bucket',
    'cinebridge_recomendacoes_geradas_total',
    'cinebridge_convites_total',
    'cinebridge_cache_recomendacoes_consultas_total',
    'cinebridge_configuracao_revisao',
    'cinebridge_configuracao_estrategia_principal',
    'cinebridge_configuracao_cache_ttl_segundos',
    'cinebridge_configuracao_cache_maximo',
    'cinebridge_configuracao_amostragem_rastreamento',
    'cinebridge_mensagens_publicadas_total',
  ],
  profissionais: [
    'cinebridge_profissionais_cadastrados',
    'cinebridge_profissionais_por_especialidade',
    'cinebridge_mensagens_consumidas_total',
    'cinebridge_mensagem_processamento_segundos_bucket',
  ],
  projetos: [
    'cinebridge_projetos_ativos',
    'cinebridge_projetos',
    'cinebridge_equipes_formadas',
    'cinebridge_receita_potencial_reais',
    'cinebridge_mensagens_consumidas_total',
    'cinebridge_mensagens_publicadas_total',
  ],
  notificacoes: [
    'cinebridge_notificacoes_entregas_total',
    'cinebridge_mensagens_consumidas_total',
    'cinebridge_mensagem_processamento_segundos_bucket',
  ],
  governanca: [
    'cinebridge_container_cpu_percentual',
    'cinebridge_container_memoria_bytes',
    'cinebridge_governanca_avaliacoes_total',
    'cinebridge_governanca_replicas',
    'cinebridge_governanca_configuracao_revisao',
  ],
};

const CAMPOS_LOG = ['timestamp', 'nivel', 'servico', 'correlacaoId', 'mensagem'];

const VAZIOS_PERMITIDOS = [
  {
    trecho: 'changes(min(cinebridge_configuracao_revisao)',
    motivo: 'anotação: só tem pontos quando a configuração do api muda',
  },
  {
    trecho: 'cinebridge_volume_dados_bytes',
    motivo: 'depende da coleta de volumes da governança (a cada 5 min no padrão)',
  },
];

const AJUDA = `Verificação da observabilidade da ATVV (CineBridge): métricas, logs, traces e dashboards.

Uso:  node scripts/verificar-observabilidade.mjs [--ajuda]

Pré-requisito: a stack no ar (docker compose up -d --build --wait) com o plugin do Loki
instalado e Node 18 ou superior. Termina com código 0 se todos os passos passaram e 1 se algum falhou.

Variáveis de ambiente (todas opcionais):
  API_URL, PROFISSIONAIS_URL, PROJETOS_URL, NOTIFICACOES_URL, GOVERNANCA_URL,
  PROMETHEUS_URL, LOKI_URL, JAEGER_URL, GRAFANA_URL
      URL completa de cada componente (padrão http://localhost:<porta>)
  API_PORTA, PROFISSIONAIS_PORTA, PROJETOS_PORTA, NOTIFICACOES_PORTA, GOVERNANCA_PORTA,
  PROMETHEUS_PORTA, LOKI_PORTA, JAEGER_UI_PORTA, GRAFANA_PORTA
      portas do host, as mesmas variáveis do docker-compose.yml
  GRAFANA_USUARIO, GRAFANA_SENHA    credenciais do Grafana (padrão admin e admin)
  VERIFICAR_TEMPO_SAUDE_MS          espera pelos /health (padrão 240000)
  VERIFICAR_TEMPO_REQUISICAO_MS     limite de cada requisição HTTP (padrão 120000)
  VERIFICAR_TEMPO_CONSISTENCIA_MS   espera pelos efeitos assíncronos (padrão 90000)
  VERIFICAR_TEMPO_CACHE_MS          espera o cache de profissionais do api aquecer (padrão 180000)
  VERIFICAR_INTERVALO_CACHE_MS      intervalo entre as tentativas do POST /projetos (padrão 3000)
  VERIFICAR_INTERVALO_MS            intervalo entre tentativas (padrão 2000)
`;

class PassoPulado extends Error {}

const estado = {
  checagensFalhas: 0,
  traceId: randomBytes(16).toString('hex'),
  projetoA: undefined,
  projetoB: undefined,
  inicioMs: Date.now(),
};

const resultados = [];

function dormir(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

function mensagemDe(erro) {
  if (erro instanceof Error) {
    const origem = erro.cause;
    const detalhe = origem?.code ?? origem?.errors?.[0]?.code ?? origem?.message ?? '';
    return detalhe ? `${erro.message} (${detalhe})` : erro.message;
  }
  return String(erro);
}

function dizer(prefixo, texto) {
  console.log(`      ${prefixo} ${texto}`);
}

function checar(condicao, descricao, detalhe) {
  if (condicao) {
    dizer('[ok]    ', descricao);
    return true;
  }
  estado.checagensFalhas += 1;
  dizer('[FALHOU]', detalhe ? `${descricao}: ${detalhe}` : descricao);
  return false;
}

async function requisitar(base, caminho, opcoes = {}) {
  const url = `${base}${caminho}`;
  const cabecalhos = { accept: 'application/json', ...(opcoes.cabecalhos ?? {}) };
  const init = { method: opcoes.metodo ?? 'GET', headers: cabecalhos };
  if (opcoes.corpo !== undefined) {
    cabecalhos['content-type'] = 'application/json';
    init.body = JSON.stringify(opcoes.corpo);
  }
  init.signal = AbortSignal.timeout(opcoes.tempoMs ?? TEMPOS_MS.requisicao);
  let resposta;
  try {
    resposta = await fetch(url, init);
  } catch (erro) {
    throw new Error(`${init.method} ${url} sem resposta: ${mensagemDe(erro)}`);
  }
  const texto = await resposta.text();
  let corpo = texto;
  try {
    corpo = texto.length > 0 ? JSON.parse(texto) : undefined;
  } catch {
    corpo = texto;
  }
  return {
    status: resposta.status,
    corpo,
    texto,
    cabecalhos: resposta.headers,
    url,
    metodo: init.method,
  };
}

function resumirCorpo(corpo) {
  const texto = typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
  if (texto === undefined) return '(vazio)';
  return texto.length > 300 ? `${texto.slice(0, 300)}...` : texto;
}

function exigirStatus(resposta, esperados) {
  const lista = Array.isArray(esperados) ? esperados : [esperados];
  if (!lista.includes(resposta.status)) {
    throw new Error(
      `${resposta.metodo} ${resposta.url} respondeu ${resposta.status} (esperado ${lista.join(' ou ')}): ${resumirCorpo(resposta.corpo)}`,
    );
  }
  return resposta;
}

async function esperarAte(descricao, tentativa, tempoMs = TEMPOS_MS.consistencia) {
  const limite = Date.now() + tempoMs;
  let ultimo = 'nenhuma tentativa concluída';
  let tentativas = 0;
  for (;;) {
    tentativas += 1;
    try {
      const resultado = await tentativa();
      if (resultado.pronto) return resultado.valor;
      ultimo = resultado.motivo ?? 'condição ainda não atendida';
    } catch (erro) {
      ultimo = mensagemDe(erro);
    }
    if (Date.now() >= limite) {
      throw new Error(
        `tempo esgotado (${Math.round(tempoMs / 1000)}s, ${tentativas} tentativas) esperando ${descricao}. Último estado: ${ultimo}`,
      );
    }
    await dormir(TEMPOS_MS.intervalo);
  }
}

async function consultarPrometheus(consulta) {
  const resposta = await requisitar(
    URLS.prometheus,
    `/api/v1/query?query=${encodeURIComponent(consulta)}`,
    { tempoMs: 15_000 },
  );
  if (resposta.status !== 200 || resposta.corpo?.status !== 'success') {
    throw new Error(`consulta ${consulta} falhou: ${resumirCorpo(resposta.corpo)}`);
  }
  return resposta.corpo.data.result;
}

async function valorPrometheus(consulta) {
  const resultado = await consultarPrometheus(consulta);
  if (resultado.length === 0) return undefined;
  return Number(resultado[0].value[1]);
}

function corpoProjeto(variacao = {}) {
  return {
    titulo: `Vozes do Sertão (observabilidade ${new Date().toISOString()})`,
    produtorId: 'produtor-1',
    genero: 'drama',
    tipoCaptacao: 'FICCAO',
    duracaoMinutos: 95,
    orcamento: 280000,
    dataInicio: '2027-03-01T00:00:00.000Z',
    dataEntrega: '2027-06-30T00:00:00.000Z',
    localizacao: { cidade: 'São Paulo', uf: 'SP', latitude: -23.5505, longitude: -46.6333 },
    requisitos: [
      { papel: 'DIRETOR', peso: 10 },
      { papel: 'DIRETOR_FOTOGRAFIA', peso: 8 },
      { papel: 'ROTEIRISTA', peso: 7 },
      { papel: 'EDITOR', peso: 6 },
      { papel: 'SONOPLASTA', peso: 5 },
      { papel: 'EFEITOS_VISUAIS', peso: 3 },
    ],
    ...variacao,
  };
}

function equipesDe(corpo) {
  return corpo?.projeto?.equipes ?? [];
}

function traceparent(traceId) {
  return `00-${traceId}-${randomBytes(8).toString('hex')}-01`;
}

async function criarProjetoComEquipes(variacao, traceId) {
  const limite = Date.now() + TEMPOS_MS.cacheQuente;
  let tentativa = 0;
  let ultimo = 'nenhuma tentativa concluída';
  for (;;) {
    tentativa += 1;
    let resposta;
    try {
      resposta = await requisitar(URLS.api, '/projetos', {
        metodo: 'POST',
        corpo: corpoProjeto(variacao),
        cabecalhos: traceId ? { traceparent: traceparent(traceId) } : {},
      });
    } catch (erro) {
      ultimo = mensagemDe(erro);
    }
    if (resposta) {
      if (resposta.status !== 201 && resposta.status < 500) exigirStatus(resposta, 201);
      const equipes = equipesDe(resposta.corpo);
      if (resposta.status === 201 && equipes.length >= 1) return resposta.corpo;
      ultimo = `HTTP ${resposta.status}: ${resumirCorpo(resposta.corpo)}`;
    }
    if (Date.now() >= limite) {
      throw new Error(
        `o api não devolveu equipes (${tentativa} tentativas). Último estado: ${ultimo}`,
      );
    }
    dizer('[aviso] ', `cache de profissionais ainda frio, nova tentativa (${tentativa})`);
    await dormir(TEMPOS_MS.intervaloCache);
  }
}

async function aceitarEResponder(projeto, papel, aceito) {
  const equipe = equipesDe(projeto)[0];
  const aceite = exigirStatus(
    await requisitar(
      URLS.api,
      `/projetos/${projeto.projeto.id}/equipes/${equipe.id}/membros/${papel}/aceite`,
      { metodo: 'POST' },
    ),
    [200, 201],
  );
  const conviteId = aceite.corpo?.convite?.id;
  if (!conviteId) throw new Error(`o aceite não devolveu o convite: ${resumirCorpo(aceite.corpo)}`);
  exigirStatus(
    await requisitar(URLS.api, `/convites/${conviteId}/resposta`, {
      metodo: 'POST',
      corpo: { aceito },
    }),
    200,
  );
}

async function passo1Saude() {
  for (const [nome, chave] of SERVICOS) {
    const base = URLS[chave];
    await esperarAte(
      `${nome} responder 200 em ${base}/health`,
      async () => {
        const resposta = await requisitar(base, '/health', { tempoMs: 5_000 });
        return resposta.status === 200
          ? { pronto: true, valor: resposta.corpo }
          : { pronto: false, motivo: `HTTP ${resposta.status}: ${resumirCorpo(resposta.corpo)}` };
      },
      TEMPOS_MS.saude,
    );
    checar(true, `${nome}: /health 200`);
  }
}

async function passo2Metricas() {
  exigirStatus(await requisitar(URLS.governanca, '/auditoria?limite=1'), 200);
  for (const [nome, chave] of SERVICOS) {
    const resposta = await requisitar(URLS[chave], '/metrics');
    exigirStatus(resposta, 200);
    const tipo = resposta.cabecalhos.get('content-type') ?? '';
    checar(
      tipo.includes('text/plain') && tipo.includes('version=0.0.4'),
      `${nome}: /metrics com content-type de texto Prometheus`,
      tipo,
    );
    const esperadas = [...METRICAS_COMUNS, ...METRICAS_DOMINIO[chave]];
    const ausentes = esperadas.filter((metrica) => !resposta.texto.includes(metrica));
    checar(
      ausentes.length === 0,
      `${nome}: ${esperadas.length} famílias de métricas presentes`,
      `ausentes: ${ausentes.join(', ')}`,
    );
    checar(
      resposta.texto.includes(`servico="${nome}"`),
      `${nome}: métricas com o rótulo servico="${nome}"`,
    );
  }
}

async function passo3Trafego() {
  await criarProjetoComEquipes({ genero: 'drama', orcamento: 300000 });
  const principal = await criarProjetoComEquipes({ genero: 'drama' }, estado.traceId);
  estado.projetoA = principal;
  dizer(
    '[ok]    ',
    `POST /projetos com traceparent (traceId ${estado.traceId}) criou o projeto ${principal.projeto.id}`,
  );
  const variacoes = [
    { genero: 'comedia', estrategia: 'regras-orcamento', orcamento: 90000 },
    { genero: 'documentario', estrategia: 'filtragem-colaborativa', orcamento: 150000 },
    { genero: 'acao', estrategia: 'similaridade-cosseno', orcamento: 400000 },
    { genero: 'terror', orcamento: 220000 },
  ];
  for (const variacao of variacoes) {
    exigirStatus(
      await requisitar(URLS.api, '/projetos', { metodo: 'POST', corpo: corpoProjeto(variacao) }),
      201,
    );
  }
  dizer('[ok]    ', `${variacoes.length} projetos de gêneros e estratégias diferentes criados`);
  const repetido = corpoProjeto({ genero: 'drama', orcamento: 333000 });
  for (let i = 0; i < 12; i += 1) {
    exigirStatus(await requisitar(URLS.api, '/projetos', { metodo: 'POST', corpo: repetido }), 201);
  }
  dizer('[ok]    ', 'o mesmo projeto enviado 12 vezes (acertos no cache de recomendações)');

  const papeis = equipesDe(principal)[0].membros.map((membro) => membro.papel);
  for (const papel of papeis) await aceitarEResponder(principal, papel, true);
  await esperarAte(
    'a finalização da equipe (a confirmação dos membros chega ao api de forma assíncrona)',
    async () => {
      const resposta = await requisitar(
        URLS.api,
        `/projetos/${principal.projeto.id}/equipes/${equipesDe(principal)[0].id}/finalizacao`,
        { metodo: 'POST' },
      );
      return resposta.status === 200
        ? { pronto: true, valor: resposta.corpo }
        : { pronto: false, motivo: `HTTP ${resposta.status}: ${resumirCorpo(resposta.corpo)}` };
    },
  );
  dizer('[ok]    ', `projeto A: ${papeis.length} convites aceitos e equipe finalizada`);

  const secundario = await criarProjetoComEquipes({ genero: 'comedia', orcamento: 120000 });
  estado.projetoB = secundario;
  const papelB = equipesDe(secundario)[0].membros[0]?.papel ?? 'DIRETOR';
  await aceitarEResponder(secundario, papelB, false);
  dizer('[ok]    ', `projeto B: convite do ${papelB} recusado`);
}

async function passo4Prometheus() {
  const esperados = SERVICOS.map(([nome]) => nome).concat('rabbitmq');
  await esperarAte(
    'todos os alvos do Prometheus em up',
    async () => {
      const resposta = await requisitar(URLS.prometheus, '/api/v1/targets?state=active');
      const alvos = resposta.corpo?.data?.activeTargets ?? [];
      const faltando = esperados.filter(
        (job) => !alvos.some((alvo) => alvo.labels.job === job && alvo.health === 'up'),
      );
      return faltando.length === 0
        ? { pronto: true, valor: alvos }
        : { pronto: false, motivo: `sem alvo up: ${faltando.join(', ')}` };
    },
    TEMPOS_MS.consistencia,
  );
  checar(true, `alvos em up: ${esperados.join(', ')}`);

  const verificacoes = [
    [
      'POST /projetos contados no api',
      'sum(cinebridge_http_requisicoes_total{servico="cinebridge-api",metodo="POST",rota="/projetos"})',
      (v) => v >= 18,
    ],
    ['recomendações geradas', 'sum(cinebridge_recomendacoes_geradas_total)', (v) => v >= 6],
    [
      'convites aceitos e recusados',
      'sum(cinebridge_convites_total{evento="aceito"}) > 0 and sum(cinebridge_convites_total{evento="recusado"}) > 0',
      (v) => v >= 1,
    ],
    [
      'consultas ao cache com acerto',
      'sum(cinebridge_cache_recomendacoes_consultas_total{resultado="acerto"})',
      (v) => v >= 1,
    ],
    ['profissionais cadastrados', 'max(cinebridge_profissionais_cadastrados)', (v) => v >= 1],
    ['equipes formadas', 'max(cinebridge_equipes_formadas)', (v) => v >= 1],
    ['projetos ativos', 'sum(cinebridge_projetos_ativos)', (v) => v >= 1],
    ['receita potencial maior que zero', 'sum(cinebridge_receita_potencial_reais)', (v) => v > 0],
    [
      'avisos entregues',
      'sum(cinebridge_notificacoes_entregas_total{resultado="entregue"})',
      (v) => v >= 1,
    ],
    [
      'fila atualizacoes-projetos do RabbitMQ presente',
      'count(rabbitmq_queue_messages_ready{queue="atualizacoes-projetos"})',
      (v) => v >= 1,
    ],
  ];
  for (const [descricao, consulta, aceita] of verificacoes) {
    const valor = await esperarAte(
      descricao,
      async () => {
        const v = await valorPrometheus(consulta);
        return v !== undefined && aceita(v)
          ? { pronto: true, valor: v }
          : { pronto: false, motivo: `valor ${v}` };
      },
      TEMPOS_MS.consistencia,
    );
    checar(true, `${descricao} (valor ${valor})`);
  }
}

async function consultarLoki(consulta, limite = 200) {
  const inicio = (Date.now() - 3_600_000) * 1_000_000;
  const caminho = `/loki/api/v1/query_range?query=${encodeURIComponent(consulta)}&limit=${limite}&start=${inicio}&direction=backward`;
  const resposta = await requisitar(URLS.loki, caminho, { tempoMs: 20_000 });
  if (resposta.status !== 200) {
    throw new Error(`Loki HTTP ${resposta.status}: ${resumirCorpo(resposta.corpo)}`);
  }
  return resposta.corpo.data.result;
}

function linhasDe(fluxos) {
  return fluxos.flatMap((fluxo) => fluxo.values.map(([, linha]) => linha));
}

function converterLinha(linha) {
  try {
    return JSON.parse(linha);
  } catch {
    return undefined;
  }
}

async function passo5Loki() {
  for (const [nome] of SERVICOS) {
    const linhas = await esperarAte(`logs de ${nome} no Loki`, async () => {
      const fluxos = await consultarLoki(`{servico="${nome}"}`, 50);
      const todas = linhasDe(fluxos);
      return todas.length > 0
        ? { pronto: true, valor: todas }
        : { pronto: false, motivo: 'nenhuma linha ainda' };
    });
    const objetos = linhas.map(converterLinha);
    checar(
      objetos.every((objeto) => objeto !== undefined),
      `${nome}: ${linhas.length} linhas, todas JSON válido`,
    );
    const completa = objetos.filter(Boolean).some((objeto) => CAMPOS_LOG.every((c) => c in objeto));
    checar(completa, `${nome}: linha com ${CAMPOS_LOG.join(', ')}`);
  }
  const esperados = ['cinebridge-api', 'cinebridge-projetos', 'cinebridge-notificacoes'];
  const porServico = await esperarAte(
    `linhas com o traceId ${estado.traceId} em ${esperados.join(', ')}`,
    async () => {
      const fluxos = await consultarLoki(`{servico=~".+"} |= "${estado.traceId}"`, 500);
      const mapa = new Map();
      for (const fluxo of fluxos) {
        for (const [, linha] of fluxo.values) {
          const objeto = converterLinha(linha);
          if (!objeto) continue;
          const lista = mapa.get(objeto.servico) ?? [];
          lista.push(objeto);
          mapa.set(objeto.servico, lista);
        }
      }
      const faltando = esperados.filter((s) => !mapa.has(s));
      return faltando.length === 0
        ? { pronto: true, valor: mapa }
        : { pronto: false, motivo: `sem linhas de: ${faltando.join(', ')}` };
    },
  );
  for (const servico of esperados) {
    const objetos = porServico.get(servico);
    checar(
      objetos.some((objeto) => objeto.correlacaoId === estado.traceId),
      `${servico}: ${objetos.length} linhas com correlacaoId igual ao traceId enviado`,
    );
  }
}

async function buscarTrace(traceId) {
  const resposta = await requisitar(URLS.jaeger, `/api/traces/${traceId}`);
  if (resposta.status !== 200) throw new Error(`Jaeger HTTP ${resposta.status}`);
  return resposta.corpo?.data?.[0];
}

async function passo6Jaeger() {
  const nomes = SERVICOS.slice(0, 4).map(([nome]) => nome);
  const servicos = await esperarAte('os serviços aparecerem no Jaeger', async () => {
    const resposta = await requisitar(URLS.jaeger, '/api/services');
    const lista = resposta.corpo?.data ?? [];
    const faltando = nomes.filter((nome) => !lista.includes(nome));
    return faltando.length === 0
      ? { pronto: true, valor: lista }
      : { pronto: false, motivo: `faltando: ${faltando.join(', ')}` };
  });
  checar(true, `serviços no Jaeger: ${servicos.join(', ')}`);
  const esperados = ['cinebridge-api', 'cinebridge-projetos', 'cinebridge-notificacoes'];
  const orfaosDe = (dados) => {
    const ids = new Set(dados.spans.map((span) => span.spanID));
    return dados.spans.filter((span) => {
      const pai = span.references?.find((r) => r.refType === 'CHILD_OF');
      return pai && !ids.has(pai.spanID);
    });
  };
  const trace = await esperarAte(
    `o trace ${estado.traceId} com spans de ${esperados.join(', ')} e todos os pais presentes`,
    async () => {
      const dados = await buscarTrace(estado.traceId).catch(() => undefined);
      if (!dados) return { pronto: false, motivo: 'trace ainda não encontrado' };
      const presentes = new Set(Object.values(dados.processes).map((p) => p.serviceName));
      const faltando = esperados.filter((s) => !presentes.has(s));
      if (faltando.length > 0) {
        return { pronto: false, motivo: `spans só de: ${[...presentes].join(', ')}` };
      }
      const orfaos = orfaosDe(dados).length;
      return orfaos <= 1
        ? { pronto: true, valor: dados }
        : { pronto: false, motivo: `${orfaos} spans com o pai ainda não exportado` };
    },
  );
  checar(true, `um único trace com spans de ${esperados.join(', ')} (${trace.spans.length} spans)`);
  const orfaos = orfaosDe(trace);
  checar(
    orfaos.length <= 1,
    'todo span não raiz tem o pai no trace (exceto o pai externo do traceparent enviado)',
    `${orfaos.length} órfãos`,
  );
  const rpc = await esperarAte(
    'um trace com cinebridge-api e cinebridge-profissionais (consulta RPC)',
    async () => {
      const resposta = await requisitar(
        URLS.jaeger,
        '/api/traces?service=cinebridge-profissionais&limit=20',
      );
      const achado = (resposta.corpo?.data ?? []).find((t) =>
        Object.values(t.processes).some((p) => p.serviceName === 'cinebridge-api'),
      );
      return achado
        ? { pronto: true, valor: achado }
        : { pronto: false, motivo: 'nenhum trace com os dois serviços' };
    },
  );
  checar(true, `trace RPC api -> profissionais: ${rpc.traceID}`);
}

async function passo7Grafana() {
  const cab = { authorization: GRAFANA_AUTORIZACAO };
  await esperarAte(
    'o Grafana responder em /api/health',
    async () => {
      const r = await requisitar(URLS.grafana, '/api/health', { tempoMs: 5_000 });
      return r.status === 200 ? { pronto: true, valor: r.corpo } : { pronto: false };
    },
    TEMPOS_MS.saude,
  );
  checar(true, 'Grafana: /api/health 200');
  const fontes = exigirStatus(
    await requisitar(URLS.grafana, '/api/datasources', { cabecalhos: cab }),
    200,
  ).corpo;
  for (const uid of ['prometheus', 'loki', 'jaeger']) {
    checar(
      fontes.some((fonte) => fonte.uid === uid),
      `fonte de dados com uid ${uid} provisionada`,
    );
    const saude = await requisitar(URLS.grafana, `/api/datasources/uid/${uid}/health`, {
      cabecalhos: cab,
      tempoMs: 20_000,
    });
    checar(saude.status === 200, `fonte ${uid}: teste de conexão OK`, resumirCorpo(saude.corpo));
  }
  const busca = exigirStatus(
    await requisitar(URLS.grafana, '/api/search?type=dash-db', { cabecalhos: cab }),
    200,
  ).corpo;
  for (const uid of [
    'cinebridge-saude-operacional',
    'cinebridge-inteligencia-negocio',
    'cinebridge-evolucao-dinamica',
  ]) {
    const item = busca.find((d) => d.uid === uid);
    checar(
      item?.folderTitle === 'CineBridge',
      `dashboard ${uid} na pasta CineBridge`,
      item ? item.folderTitle : 'não encontrado',
    );
  }
}

function coletarPaineis(lista, destino = []) {
  for (const painel of lista ?? []) {
    destino.push(painel);
    coletarPaineis(painel.panels, destino);
  }
  return destino;
}

function substituirVariaveis(consulta) {
  return consulta
    .replaceAll('$__rate_interval', '1m')
    .replaceAll('$__interval', '1m')
    .replaceAll('$__range', '1h')
    .replaceAll('$servico', '.*')
    .replaceAll('$estrategia', '.*')
    .replaceAll('$genero', '.*');
}

async function passo8Paineis() {
  const cab = { authorization: GRAFANA_AUTORIZACAO };
  const arquivos = readdirSync(PASTA_DASHBOARDS).filter((nome) => nome.endsWith('.json'));
  let total = 0;
  for (const arquivo of arquivos) {
    const local = JSON.parse(readFileSync(join(PASTA_DASHBOARDS, arquivo), 'utf8'));
    const remoto = exigirStatus(
      await requisitar(URLS.grafana, `/api/dashboards/uid/${local.uid}`, { cabecalhos: cab }),
      200,
    ).corpo.dashboard;
    const paineis = coletarPaineis(remoto.panels).filter((p) => p.type !== 'row');
    const consultas = [];
    for (const painel of paineis) {
      for (const alvo of painel.targets ?? []) {
        if (alvo.datasource?.type === 'prometheus' && alvo.expr) {
          consultas.push([painel.title, alvo.expr]);
        }
      }
    }
    for (const variavel of remoto.templating?.list ?? []) {
      const m = /label_values\((\w+),/.exec(variavel.definition ?? '');
      if (m) consultas.push([`variável ${variavel.name}`, `count(${m[1]})`]);
    }
    for (const anotacao of remoto.annotations?.list ?? []) {
      if (anotacao.datasource?.type === 'prometheus' && anotacao.expr) {
        consultas.push([`anotação ${anotacao.name}`, anotacao.expr]);
      }
    }
    let vazios = 0;
    for (const [titulo, expr] of consultas) {
      total += 1;
      const consulta = substituirVariaveis(expr);
      const permitido = VAZIOS_PERMITIDOS.find((p) => expr.includes(p.trecho));
      let resultado;
      try {
        resultado = await consultarPrometheus(consulta);
      } catch (erro) {
        checar(false, `${remoto.title} / ${titulo}: consulta executa`, mensagemDe(erro));
        continue;
      }
      if (resultado.length > 0) continue;
      if (permitido) {
        dizer('[info]  ', `${remoto.title} / ${titulo}: vazio permitido (${permitido.motivo})`);
        continue;
      }
      vazios += 1;
      checar(false, `${remoto.title} / ${titulo}: consulta com resultado`, consulta);
    }
    if (vazios === 0) {
      checar(true, `${remoto.title}: ${paineis.length} painéis, ${consultas.length} consultas`);
    }
  }
  dizer('[info]  ', `${total} consultas Prometheus executadas com as variáveis em ".*"`);
}

const PASSOS = [
  {
    titulo: 'Os cinco serviços estão saudáveis',
    requisitos: 'R01, R33',
    executar: passo1Saude,
  },
  {
    titulo: '/metrics em formato Prometheus, com métricas comuns e de domínio',
    requisitos: 'R02, R03, R04, R05, R06, R07, R08, R09, R10, R11',
    executar: passo2Metricas,
  },
  {
    titulo: 'Tráfego real: projetos, cache, convites aceitos e recusados, equipe finalizada',
    requisitos: 'R03, R04, R05, R06, R07, R08, R09, R10, R11, R24',
    executar: passo3Trafego,
  },
  {
    titulo: 'Prometheus coletando os alvos e as métricas de domínio',
    requisitos: 'R15, R16, R03, R08, R09, R10, R11',
    executar: passo4Prometheus,
  },
  {
    titulo: 'Loki recebendo logs JSON com correlação',
    requisitos: 'R12, R13, R14, R18',
    executar: passo5Loki,
  },
  {
    titulo: 'Jaeger exibindo o trace ponta a ponta',
    requisitos: 'R14, R19',
    executar: passo6Jaeger,
  },
  {
    titulo: 'Grafana provisionado com fontes e dashboards',
    requisitos: 'R17, R22',
    executar: passo7Grafana,
  },
  {
    titulo: 'Cada painel dos três dashboards tem dados',
    requisitos: 'R23, R24, R25, R32',
    executar: passo8Paineis,
  },
];

async function executarPasso(indice, passo) {
  const numero = indice + 1;
  console.log(`\n[${numero}/${PASSOS.length}] ${passo.titulo}`);
  console.log(`      cobre: ${passo.requisitos}`);
  const inicio = Date.now();
  const falhasAntes = estado.checagensFalhas;
  let situacao = 'PASSOU';
  let motivo = '';
  try {
    await passo.executar();
    if (estado.checagensFalhas > falhasAntes) {
      situacao = 'FALHOU';
      motivo = `${estado.checagensFalhas - falhasAntes} verificação(ões) reprovada(s)`;
    }
  } catch (erro) {
    if (erro instanceof PassoPulado) {
      situacao = 'PULADO';
      motivo = erro.message;
    } else {
      situacao = 'FALHOU';
      motivo = mensagemDe(erro);
    }
  }
  const segundos = ((Date.now() - inicio) / 1000).toFixed(1);
  if (situacao === 'PASSOU') console.log(`      => PASSOU (${segundos}s)`);
  else if (situacao === 'PULADO') console.log(`      => PULADO: ${motivo}`);
  else console.log(`      => FALHOU (${segundos}s): ${motivo}`);
  resultados.push({ numero, titulo: passo.titulo, situacao, motivo, segundos });
}

function imprimirResumo() {
  console.log('\n==================== Resumo ====================');
  for (const item of resultados) {
    const detalhe = item.situacao === 'PASSOU' ? '' : ` -> ${item.motivo}`;
    console.log(`${item.situacao.padEnd(6)}  ${item.numero}. ${item.titulo}${detalhe}`);
  }
  const falhou = resultados.filter((item) => item.situacao === 'FALHOU').length;
  const passou = resultados.filter((item) => item.situacao === 'PASSOU').length;
  const pulados = resultados.filter((item) => item.situacao === 'PULADO').length;
  console.log(`\n${passou} passaram, ${falhou} falharam, ${pulados} pulados.`);
  console.log(`traceId do tráfego: ${estado.traceId}`);
  console.log(
    `Grafana: ${URLS.grafana} (admin/admin) | Prometheus: ${URLS.prometheus} | Jaeger: ${URLS.jaeger}`,
  );
  if (falhou > 0) {
    console.log('\nRESULTADO: FALHOU');
    return 1;
  }
  console.log('\nRESULTADO: PASSOU');
  return 0;
}

async function principal() {
  if (process.argv.includes('--ajuda') || process.argv.includes('-h')) {
    console.log(AJUDA);
    return 0;
  }
  const [maior] = process.versions.node.split('.').map(Number);
  if (maior < 18) {
    console.error(`Node ${process.versions.node} não tem fetch: use Node 18 ou superior.`);
    return 1;
  }
  console.log('Verificação da observabilidade da stack CineBridge (ATVV)');
  for (const [indice, passo] of PASSOS.entries()) {
    await executarPasso(indice, passo);
  }
  return imprimirResumo();
}

principal().then(
  (codigo) => {
    process.exitCode = codigo;
  },
  (erro) => {
    console.error(`Erro inesperado: ${mensagemDe(erro)}`);
    process.exitCode = 1;
  },
);
