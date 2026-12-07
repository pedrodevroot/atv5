import { randomInt } from 'node:crypto';

const env = process.env;

const URLS = {
  api: env.API_URL ?? `http://localhost:${env.API_PORTA ?? 3000}`,
  projetos: env.PROJETOS_URL ?? `http://localhost:${env.PROJETOS_PORTA ?? 3002}`,
  governanca: env.GOVERNANCA_URL ?? `http://localhost:${env.GOVERNANCA_PORTA ?? 3004}`,
  prometheus: env.PROMETHEUS_URL ?? `http://localhost:${env.PROMETHEUS_PORTA ?? 9090}`,
  loki: env.LOKI_URL ?? `http://localhost:${env.LOKI_PORTA ?? 3100}`,
  rabbitmq: env.RABBITMQ_API_URL ?? `http://localhost:${env.RABBITMQ_UI_PORTA ?? 15672}`,
};

const RABBITMQ = {
  usuario: env.RABBITMQ_USER ?? 'guest',
  senha: env.RABBITMQ_PASSWORD ?? 'guest',
  vhost: env.RABBITMQ_VHOST ?? '/',
};

const TEMPOS_MS = {
  saude: Number(env.VERIFICAR_TEMPO_SAUDE_MS ?? 240_000),
  requisicao: Number(env.VERIFICAR_TEMPO_REQUISICAO_MS ?? 60_000),
  acao: Number(env.VERIFICAR_TEMPO_ACAO_MS ?? 600_000),
  consistencia: Number(env.VERIFICAR_TEMPO_CONSISTENCIA_MS ?? 90_000),
  intervalo: Number(env.VERIFICAR_INTERVALO_MS ?? 3_000),
};

const CONCORRENCIA_CARGA = Number(env.VERIFICAR_CARGA_CONCORRENCIA ?? 8);

const AJUDA = `Verificação da governança autônoma da ATVV (CineBridge): as 4 ações.

Uso:  node scripts/verificar-governanca.mjs [--ajuda]

Pré-requisito: a stack no ar com os limiares e janelas curtos do compose.demo.yml:
  docker compose -f docker-compose.yml -f compose.demo.yml up -d --wait
Termina com código 0 se todos os passos passaram e 1 se algum falhou. O script gera tráfego
sozinho (nenhuma ação manual) e leva alguns minutos, porque as regras avaliam janelas de 1 a 5 minutos.

Variáveis de ambiente (todas opcionais):
  API_URL, GOVERNANCA_URL, PROMETHEUS_URL, LOKI_URL, RABBITMQ_API_URL
      URL completa de cada componente (padrão http://localhost:<porta>)
  API_PORTA, GOVERNANCA_PORTA, PROMETHEUS_PORTA, LOKI_PORTA, RABBITMQ_UI_PORTA
      portas do host, as mesmas variáveis do docker-compose.yml
  RABBITMQ_USER, RABBITMQ_PASSWORD, RABBITMQ_VHOST
      credenciais da API de gerenciamento (padrão guest, guest e /)
  VERIFICAR_TEMPO_ACAO_MS           espera máxima por cada ação da governança (padrão 600000)
  VERIFICAR_TEMPO_SAUDE_MS          espera pelo /health (padrão 240000)
  VERIFICAR_TEMPO_CONSISTENCIA_MS   espera pelos efeitos assíncronos (padrão 90000)
  VERIFICAR_TEMPO_REQUISICAO_MS     limite de cada requisição HTTP (padrão 60000)
  VERIFICAR_INTERVALO_MS            intervalo entre tentativas (padrão 3000)
  VERIFICAR_CARGA_CONCORRENCIA      requisições simultâneas da carga (padrão 8)
`;

class PassoPulado extends Error {}

const estado = {
  checagensFalhas: 0,
  inicioMs: Date.now(),
  ttlAntes: undefined,
  servicoEscalado: undefined,
  carga: undefined,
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
  return { status: resposta.status, corpo, url, metodo: init.method };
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
        `tempo esgotado (${Math.round(tempoMs / 1000)}s, ${tentativas} tentativas) esperando ${descricao}. Último estado: ${ultimo}. Confira se a governança foi iniciada com o compose.demo.yml e se o estado anterior foi limpo (instruções no fim da execução).`,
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

function autorizacaoRabbitmq() {
  return `Basic ${Buffer.from(`${RABBITMQ.usuario}:${RABBITMQ.senha}`).toString('base64')}`;
}

function corpoProjeto(variacao = {}) {
  return {
    titulo: `Carga da governança ${new Date().toISOString()}`,
    produtorId: 'produtor-governanca',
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

function corpoDistinto() {
  return corpoProjeto({
    orcamento: randomInt(50_000, 900_000),
    duracaoMinutos: randomInt(30, 240),
  });
}

const CORPO_REPETIDO = corpoProjeto({ orcamento: 271_828, duracaoMinutos: 99 });

function iniciarCarga(gerador) {
  const controle = { ativa: true, enviadas: 0, falhas: 0 };
  const trabalhador = async () => {
    while (controle.ativa) {
      try {
        const resposta = await fetch(`${URLS.api}/projetos`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(gerador()),
          signal: AbortSignal.timeout(TEMPOS_MS.requisicao),
        });
        await resposta.arrayBuffer();
        controle.enviadas += 1;
        if (resposta.status >= 500) controle.falhas += 1;
      } catch {
        controle.falhas += 1;
        await dormir(500);
      }
    }
  };
  controle.concluida = Promise.all(Array.from({ length: CONCORRENCIA_CARGA }, trabalhador));
  return controle;
}

async function pararCarga() {
  const carga = estado.carga;
  if (!carga) return;
  carga.ativa = false;
  await carga.concluida;
  dizer('[info]  ', `carga encerrada: ${carga.enviadas} requisições, ${carga.falhas} com falha`);
  estado.carga = undefined;
}

function trocarCarga(gerador, descricao) {
  const anterior = estado.carga;
  estado.carga = iniciarCarga(gerador);
  dizer('[info]  ', `carga iniciada: ${descricao} (${CONCORRENCIA_CARGA} requisições simultâneas)`);
  if (anterior) {
    anterior.ativa = false;
  }
}

async function auditoria() {
  const resposta = await requisitar(URLS.governanca, '/auditoria?limite=200');
  exigirStatus(resposta, 200);
  return resposta.corpo?.entradas ?? [];
}

async function esperarAcao(acoes, descricao, desde = 0, servico = undefined) {
  const lista = Array.isArray(acoes) ? acoes : [acoes];
  return esperarAte(
    descricao ?? `a ação ${lista.join(' ou ')} na auditoria`,
    async () => {
      const entradas = await auditoria();
      const achada = entradas.find(
        (entrada) =>
          lista.includes(entrada.acao) &&
          Date.parse(entrada.timestamp) >= desde &&
          (servico === undefined ||
            entrada.depois?.servico === servico ||
            entrada.antes?.servico === servico),
      );
      return achada
        ? { pronto: true, valor: achada }
        : {
            pronto: false,
            motivo: `ações vistas: ${entradas.map((e) => e.acao).join(', ') || 'nenhuma'}`,
          };
    },
    TEMPOS_MS.acao,
  );
}

function descreverAcao(entrada) {
  return `${entrada.regra}/${entrada.acao} (revisão ${entrada.revisao}): ${entrada.motivo}`;
}

async function passo1Canal() {
  await esperarAte(
    'o /health da governança',
    async () => {
      const resposta = await requisitar(URLS.governanca, '/health', { tempoMs: 5_000 });
      return resposta.status === 200
        ? { pronto: true, valor: resposta.corpo }
        : { pronto: false, motivo: `HTTP ${resposta.status}: ${resumirCorpo(resposta.corpo)}` };
    },
    TEMPOS_MS.saude,
  );
  checar(true, 'governança: /health 200');
  const cab = { authorization: autorizacaoRabbitmq() };
  const vhost = encodeURIComponent(RABBITMQ.vhost);
  const exchange = exigirStatus(
    await requisitar(URLS.rabbitmq, `/api/exchanges/${vhost}/cinebridge.governanca`, {
      cabecalhos: cab,
    }),
    200,
  ).corpo;
  checar(
    exchange.type === 'topic' && exchange.durable === true,
    'exchange cinebridge.governanca é topic e durável',
    `type=${exchange.type} durable=${exchange.durable}`,
  );
  const filas = await esperarAte(
    'filas governanca.cinebridge-api.* com consumidor e ligação configuracao.cinebridge-api',
    async () => {
      const todas = exigirStatus(
        await requisitar(URLS.rabbitmq, `/api/queues/${vhost}`, { cabecalhos: cab }),
        200,
      ).corpo;
      const minhas = todas.filter((fila) => fila.name.startsWith('governanca.cinebridge-api.'));
      if (minhas.length === 0) return { pronto: false, motivo: 'nenhuma fila ainda' };
      const ligacoes = exigirStatus(
        await requisitar(
          URLS.rabbitmq,
          `/api/exchanges/${vhost}/cinebridge.governanca/bindings/source`,
          { cabecalhos: cab },
        ),
        200,
      ).corpo;
      const semLigacao = minhas.filter(
        (fila) =>
          !ligacoes.some(
            (l) => l.destination === fila.name && l.routing_key === 'configuracao.cinebridge-api',
          ),
      );
      const semConsumidor = minhas.filter((fila) => fila.consumers !== 1);
      return semLigacao.length === 0 && semConsumidor.length === 0
        ? { pronto: true, valor: minhas }
        : {
            pronto: false,
            motivo: `${semLigacao.length} sem ligação, ${semConsumidor.length} sem 1 consumidor`,
          };
    },
  );
  checar(
    true,
    `${filas.length} filas exclusivas dos processos do api, cada uma com 1 consumidor e a chave configuracao.cinebridge-api`,
  );
}

async function passo2CacheBaixo() {
  estado.ttlAntes = await valorPrometheus('max(cinebridge_configuracao_cache_ttl_segundos)');
  dizer(
    '[info]  ',
    estado.ttlAntes === undefined
      ? 'TTL do cache antes: o Prometheus ainda não tem amostra (stack recém-iniciada)'
      : `TTL do cache antes: ${estado.ttlAntes}s`,
  );
  trocarCarga(corpoDistinto, 'projetos todos diferentes, sem estratégia (acerto do cache baixo)');
  const acao = await esperarAcao(['aumentar-ttl-cache', 'aumentar-capacidade-cache']);
  dizer('[ok]    ', `auditoria: ${descreverAcao(acao)}`);
  const campo =
    acao.acao === 'aumentar-ttl-cache'
      ? 'cinebridge_configuracao_cache_ttl_segundos'
      : 'cinebridge_configuracao_cache_maximo';
  const valor = await esperarAte(`o api aplicar ${campo} novo`, async () => {
    const atual = await valorPrometheus(`max(${campo})`);
    const alvo =
      acao.acao === 'aumentar-ttl-cache'
        ? acao.depois.cache.ttlMs / 1000
        : acao.depois.cache.maximo;
    return atual === alvo
      ? { pronto: true, valor: atual }
      : { pronto: false, motivo: `${campo}=${atual}, esperado ${alvo}` };
  });
  checar(true, `${campo} = ${valor} no api`);
  await esperarAte('todos os processos do api na revisão da ação', async () => {
    const minima = await valorPrometheus('min(cinebridge_configuracao_revisao)');
    return minima !== undefined && minima >= acao.revisao
      ? { pronto: true, valor: minima }
      : { pronto: false, motivo: `min(revisao)=${minima}, esperado >= ${acao.revisao}` };
  });
  checar(true, `min(cinebridge_configuracao_revisao) >= ${acao.revisao}`);
}

async function passo3Latencia() {
  const acao = await esperarAcao('alternar-estrategia');
  dizer('[ok]    ', `auditoria: ${descreverAcao(acao)}`);
  checar(
    acao.depois?.estrategiaPrincipal === 'regras-orcamento',
    'a estratégia principal passou a regras-orcamento',
    resumirCorpo(acao.depois),
  );
  await esperarAte(
    'cinebridge_configuracao_estrategia_principal{estrategia="regras-orcamento"} == 1',
    async () => {
      const v = await valorPrometheus(
        'max(cinebridge_configuracao_estrategia_principal{estrategia="regras-orcamento"})',
      );
      return v === 1 ? { pronto: true, valor: v } : { pronto: false, motivo: `valor ${v}` };
    },
  );
  checar(true, 'o medidor do api mostra regras-orcamento como principal');
  const estrategias = await esperarAte(
    'um POST /projetos sem estratégia usar regras-orcamento',
    async () => {
      const resposta = await requisitar(URLS.api, '/projetos', {
        metodo: 'POST',
        corpo: corpoProjeto({ orcamento: randomInt(50_000, 900_000) }),
      });
      return resposta.status === 201 && resposta.corpo?.estrategia === 'regras-orcamento'
        ? { pronto: true, valor: resposta.corpo }
        : {
            pronto: false,
            motivo: `HTTP ${resposta.status}, estratégia ${resposta.corpo?.estrategia}`,
          };
    },
  );
  const registrado = await esperarAte(
    'o projetos registrar a estratégia regras-orcamento',
    async () => {
      const resposta = await requisitar(URLS.projetos, `/projetos/${estrategias.projeto.id}`);
      return resposta.status === 200 && resposta.corpo?.estrategia === 'regras-orcamento'
        ? { pronto: true, valor: resposta.corpo }
        : { pronto: false, motivo: `HTTP ${resposta.status}` };
    },
  );
  checar(
    registrado.estrategia === 'regras-orcamento',
    `projeto ${registrado.id} registrado no cinebridge-projetos com estrategia "regras-orcamento"`,
  );
}

async function passo4CacheAlto() {
  const desde = Date.now();
  trocarCarga(() => CORPO_REPETIDO, 'o mesmo projeto repetido (acerto do cache alto)');
  const acao = await esperarAcao('reduzir-ttl-cache', undefined, desde);
  dizer('[ok]    ', `auditoria: ${descreverAcao(acao)}`);
  const ttl = await esperarAte('o TTL novo no api', async () => {
    const atual = await valorPrometheus('max(cinebridge_configuracao_cache_ttl_segundos)');
    return atual === acao.depois.cache.ttlMs / 1000
      ? { pronto: true, valor: atual }
      : { pronto: false, motivo: `TTL ${atual}` };
  });
  checar(
    ttl < acao.antes.cache.ttlMs / 1000,
    `TTL do cache desceu de ${acao.antes.cache.ttlMs / 1000}s para ${ttl}s`,
    `antes ${acao.antes.cache.ttlMs / 1000}s, agora ${ttl}s`,
  );
}

async function passo5Escala() {
  trocarCarga(corpoDistinto, 'projetos diferentes para elevar a CPU');
  const criar = await esperarAcao('criar-replica');
  dizer('[ok]    ', `auditoria: ${descreverAcao(criar)}`);
  const servico = criar.depois?.servico ?? criar.antes?.servico ?? criar.medicao?.servico;
  estado.servicoEscalado = servico;
  if (!servico) {
    throw new Error(`a auditoria de criar-replica não informa o serviço: ${resumirCorpo(criar)}`);
  }
  const replicas = await esperarAte(
    `cinebridge_governanca_replicas{servico="${servico}"} >= 1`,
    async () => {
      const v = await valorPrometheus(`max(cinebridge_governanca_replicas{servico="${servico}"})`);
      return v !== undefined && v >= 1
        ? { pronto: true, valor: v }
        : { pronto: false, motivo: `valor ${v}` };
    },
  );
  checar(true, `${servico}: ${replicas} réplica(s) ativa(s)`);
  const alvos = await esperarAte(
    `o Prometheus coletar o serviço ${servico} e a réplica (count(up) == 2)`,
    async () => {
      const v = await valorPrometheus(`count(up{job="${servico}"} == 1)`);
      return v !== undefined && v >= 2
        ? { pronto: true, valor: v }
        : { pronto: false, motivo: `valor ${v}` };
    },
  );
  checar(
    true,
    `Prometheus coleta ${alvos} alvos em up para ${servico} (original e réplica pelo DNS da rede)`,
  );
  await pararCarga();
  const remover = await esperarAcao(
    'remover-replicas',
    undefined,
    Date.parse(criar.timestamp),
    servico,
  );
  dizer('[ok]    ', `auditoria: ${descreverAcao(remover)}`);
  await esperarAte(`count(up{job="${servico}"} == 1) voltar a 1`, async () => {
    const v = await valorPrometheus(`count(up{job="${servico}"} == 1)`);
    return v === 1 ? { pronto: true, valor: v } : { pronto: false, motivo: `valor ${v}` };
  });
  checar(true, `${servico}: só o container original ficou como alvo`);
}

async function passo6Volumes() {
  const logs = await esperarAcao('rotacionar-logs');
  dizer('[ok]    ', `auditoria: ${descreverAcao(logs)}`);
  const pedidos = await requisitar(URLS.loki, '/loki/api/v1/delete');
  checar(
    pedidos.status === 200 && Array.isArray(pedidos.corpo) && pedidos.corpo.length >= 1,
    'Loki lista pelo menos um pedido de exclusão de logs antigos',
    `HTTP ${pedidos.status}: ${resumirCorpo(pedidos.corpo)}`,
  );
  const traces = await esperarAcao('reduzir-amostragem-traces');
  dizer('[ok]    ', `auditoria: ${descreverAcao(traces)}`);
  const amostragem = await esperarAte(
    'min(cinebridge_configuracao_amostragem_rastreamento) < 1',
    async () => {
      const v = await valorPrometheus('min(cinebridge_configuracao_amostragem_rastreamento)');
      return v !== undefined && v < 1
        ? { pronto: true, valor: v }
        : { pronto: false, motivo: `valor ${v}` };
    },
  );
  checar(true, `amostragem de traces do api reduzida para ${amostragem}`);
}

async function passo7Auditoria() {
  const entradas = await auditoria();
  const acoes = new Set(entradas.map((entrada) => entrada.acao));
  for (const acao of [
    'alternar-estrategia',
    'reduzir-ttl-cache',
    'criar-replica',
    'remover-replicas',
    'rotacionar-logs',
    'reduzir-amostragem-traces',
  ]) {
    checar(acoes.has(acao), `/auditoria registra ${acao}`);
  }
  checar(
    acoes.has('aumentar-ttl-cache') || acoes.has('aumentar-capacidade-cache'),
    '/auditoria registra o aumento do cache (TTL ou capacidade)',
  );
  const total = await esperarAte('sum(cinebridge_governanca_acoes_total) > 0', async () => {
    const v = await valorPrometheus('sum(cinebridge_governanca_acoes_total)');
    return v !== undefined && v > 0
      ? { pronto: true, valor: v }
      : { pronto: false, motivo: `valor ${v}` };
  });
  checar(true, `cinebridge_governanca_acoes_total soma ${total}`);
  const inicio = (estado.inicioMs - 60_000) * 1_000_000;
  const linhas = await esperarAte('os logs de auditoria no Loki', async () => {
    const consulta = '{servico="cinebridge-governanca"} | json | auditoria="true"';
    const resposta = await requisitar(
      URLS.loki,
      `/loki/api/v1/query_range?query=${encodeURIComponent(consulta)}&limit=200&start=${inicio}`,
      { tempoMs: 20_000 },
    );
    const fluxos = resposta.corpo?.data?.result ?? [];
    const todas = fluxos.flatMap((fluxo) => fluxo.values.map(([, linha]) => linha));
    return todas.length >= acoes.size
      ? { pronto: true, valor: todas }
      : { pronto: false, motivo: `${todas.length} linhas, esperado >= ${acoes.size}` };
  });
  checar(true, `Loki devolve ${linhas.length} registros de auditoria da governança`);
  const acoesNoLoki = new Set(
    linhas
      .map((linha) => {
        try {
          return JSON.parse(linha).acao;
        } catch {
          return undefined;
        }
      })
      .filter(Boolean),
  );
  checar(
    [...acoes].every((acao) => acoesNoLoki.has(acao)),
    'toda ação da /auditoria também aparece no Loki',
    `faltando no Loki: ${[...acoes].filter((a) => !acoesNoLoki.has(a)).join(', ')}`,
  );
  // Mesma consulta do painel "Ações da governança no período" (Loki), com $__range = 1h.
  const consultaTabela =
    'sum by (regra, acao) (count_over_time({servico="cinebridge-governanca"} | json | auditoria="true" [1h]))';
  const umaHoraAtras = Date.now() - 3_600_000;
  const esperado = new Map();
  for (const entrada of entradas) {
    if (Date.parse(entrada.timestamp) >= umaHoraAtras) {
      esperado.set(entrada.acao, (esperado.get(entrada.acao) ?? 0) + 1);
    }
  }
  const linhasTabela = await esperarAte(
    'a tabela "Ações da governança no período" contar cada ação da /auditoria',
    async () => {
      const resposta = await requisitar(
        URLS.loki,
        `/loki/api/v1/query?query=${encodeURIComponent(consultaTabela)}`,
        { tempoMs: 20_000 },
      );
      const tabela = resposta.corpo?.data?.result ?? [];
      const contagem = new Map(tabela.map((linha) => [linha.metric.acao, Number(linha.value[1])]));
      const abaixo = [...esperado].filter(([acao, n]) => (contagem.get(acao) ?? 0) < n);
      return abaixo.length === 0
        ? { pronto: true, valor: tabela.length }
        : { pronto: false, motivo: `abaixo da /auditoria: ${abaixo.map(([a]) => a).join(', ')}` };
    },
  );
  checar(
    true,
    `o painel "Ações da governança no período" tem ${linhasTabela} linhas e conta cada ação da /auditoria`,
  );
}

const PASSOS = [
  {
    titulo: 'Canal governança -> api (exchange, filas exclusivas e ligações)',
    requisitos: 'R26',
    executar: passo1Canal,
  },
  {
    titulo: 'Cache com acerto baixo: TTL ou capacidade sobem',
    requisitos: 'R28, R26',
    executar: passo2CacheBaixo,
  },
  {
    titulo: 'Latência do recomendador principal: troca de estratégia',
    requisitos: 'R27',
    executar: passo3Latencia,
  },
  {
    titulo: 'Cache com acerto alto: TTL desce',
    requisitos: 'R28',
    executar: passo4CacheAlto,
  },
  {
    titulo: 'CPU alta cria réplica; CPU baixa remove',
    requisitos: 'R29',
    executar: passo5Escala,
  },
  {
    titulo: 'Volumes crescendo: rotação de logs e amostragem de traces',
    requisitos: 'R30',
    executar: passo6Volumes,
  },
  {
    titulo: 'Auditoria e correlação (API, Loki e métricas)',
    requisitos: 'R25, R27',
    executar: passo7Auditoria,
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
  console.log(
    '\nPara voltar ao estado padrão (a governança guarda o estado no volume e o api guarda a configuração em memória):',
  );
  console.log(
    '  docker compose -f docker-compose.yml -f compose.demo.yml rm -sf cinebridge-governanca',
  );
  console.log('  docker volume rm cinebridge-governanca-dados');
  console.log('  docker compose restart cinebridge-api');
  console.log('  docker compose up -d cinebridge-governanca');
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
  console.log('Verificação da governança autônoma da stack CineBridge (ATVV)');
  console.log(
    `api ${URLS.api} | governança ${URLS.governanca} | prometheus ${URLS.prometheus} | loki ${URLS.loki} | rabbitmq ${URLS.rabbitmq}`,
  );
  try {
    for (const [indice, passo] of PASSOS.entries()) {
      await executarPasso(indice, passo);
    }
  } finally {
    await pararCarga();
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
