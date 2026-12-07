# CineBridge — Recomendação e Orquestração de Equipes em Microsserviços

API REST que recebe um projeto audiovisual, ranqueia os profissionais cadastrados
para cada papel técnico e monta sugestões de equipe dentro do orçamento e do prazo,
notificando os envolvidos e registrando tudo em auditoria. Cada tipo de projeto
(documentário, animação, publicidade e ficção) tem os próprios dados, regras de
validação, recomendador e avisos.

Desde a ATVIV a plataforma **CineBridge** roda em **quatro microsserviços** Node.js/TypeScript —
`cinebridge-api` (recomendação e orquestração), `cinebridge-profissionais`, `cinebridge-projetos` e
`cinebridge-notificacoes` —, cada um com o **próprio PostgreSQL**, conversando **só pelo RabbitMQ**
(`cinebridge-mq`).

Na ATVV a plataforma passou a se observar e a se ajustar sozinha: cada serviço expõe métricas no
formato Prometheus (`prom-client`), escreve logs JSON (`pino`) que o driver de logging do Docker
entrega ao **Loki** e propaga o trace do OpenTelemetry pelo HTTP e pelo RabbitMQ até o **Jaeger**.
O **Prometheus** coleta tudo, o **Grafana** mostra três dashboards prontos e o novo microsserviço
`cinebridge-governanca` consulta o Prometheus e, sem intervenção humana, troca a estratégia de
recomendação, ajusta o cache, cria e remove réplicas pela API do Docker e controla o crescimento de
logs e traces. Os **14 containers** sobem juntos com um `docker compose up -d`, na rede
`cinebridge-net`, com health check em todos, menos no Loki (a imagem dele não tem shell).

**Atividades ATVI a ATVV** — Técnicas de Programação — Prof. Dr. Eng. Gerson Penha

| Atividade  | O que entrega                                                                                                                                                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **ATVI**   | O microsserviço com **Strategy**, **Template Method**, **Observer** e **Visitor**                                                                                                                                                                                        |
| **ATVII**  | Análise crítica do código da ATVI ([docs/analise-critica.md](docs/analise-critica.md)) e refatoração com **Prototype**, **Factory Method** e **Abstract Factory**                                                                                                        |
| **ATVIII** | Análise de anti-padrões ([docs/analise-antipadroes.md](docs/analise-antipadroes.md)) e extensão com **Adapter**, **Composite** e **Decorator**                                                                                                                           |
| **ATVIV**  | Containerização em **4 microsserviços**, cada um com seu **PostgreSQL**, mensageria com **RabbitMQ** (`amqplib`), **health checks** e **Docker Compose**                                                                                                                 |
| **ATVV**   | Observabilidade com **Prometheus**, **Grafana**, **Loki** e **Jaeger** (métricas `prom-client`, logs JSON `pino`, rastreamento **OpenTelemetry**), 3 dashboards e o microsserviço **`cinebridge-governanca`**, que ajusta estratégia, cache, réplicas e retenção sozinho |

---

## Tecnologias

|                                               | Versão                                                                  |
| --------------------------------------------- | ----------------------------------------------------------------------- |
| Node.js (LTS)                                 | 22 (imagem `node:22-alpine`)                                            |
| TypeScript (modo estrito)                     | 6                                                                       |
| Fastify + TypeBox                             | 5 / 1                                                                   |
| TypeORM (api)                                 | 1.1                                                                     |
| `pg` (profissionais, projetos e notificações) | 8                                                                       |
| PostgreSQL                                    | 15 (`postgres:15-alpine`)                                               |
| RabbitMQ                                      | 3 (`rabbitmq:3-management-alpine`)                                      |
| `amqplib`                                     | 2.4                                                                     |
| Vitest                                        | 5                                                                       |
| Docker Compose                                | v2 (`docker compose`)                                                   |
| `pino` (logs JSON)                            | 10                                                                      |
| `prom-client` (métricas)                      | 15                                                                      |
| OpenTelemetry (`@opentelemetry/api` / SDK)    | 1.9 / 2.12                                                              |
| Prometheus                                    | 3.16 (`prom/prometheus:v3.16.0`)                                        |
| Grafana                                       | 13.3 (`grafana/grafana:13.3.2`)                                         |
| Loki + driver de logging do Docker            | 3.7 (`grafana/loki:3.7.11`, plugin `grafana/loki-docker-driver:3.7.11`) |
| Jaeger                                        | 1.76 (`jaegertracing/all-in-one:1.76.0`)                                |

## O que precisa estar instalado na máquina

| Programa                                                         | Para quê                               | Download                                       |
| ---------------------------------------------------------------- | -------------------------------------- | ---------------------------------------------- |
| **Git**                                                          | clonar o repositório                   | https://git-scm.com/downloads                  |
| **Docker Desktop** (Windows 10/11, com WSL 2)                    | executar os 14 containers              | https://www.docker.com/products/docker-desktop |
| **Docker Engine + plugin Compose** (Ubuntu 24.04.3+ e derivadas) | executar os 14 containers              | https://docs.docker.com/engine/install/ubuntu/ |
| **Node.js 22.12+** (LTS, versão no `.nvmrc`)                     | testes, demonstração e desenvolvimento | https://nodejs.org                             |

No Ubuntu, instale o Docker Engine pelo repositório oficial da Docker (pacotes `docker-ce` e
`docker-compose-plugin`) e acrescente o usuário ao grupo `docker`
(`sudo usermod -aG docker $USER`; depois saia e entre de novo na sessão).

Os logs dos serviços chegam ao Loki pelo **driver de logging do Loki**, um plugin do Docker
instalado **uma vez por máquina** (Docker Desktop ou Docker Engine, no Windows e no Ubuntu):

```bash
docker plugin install grafana/loki-docker-driver:3.7.11-amd64 --alias loki --grant-all-permissions
```

Em máquina ARM (por exemplo, Ubuntu em ARM), a tag é `3.7.11-arm64`. Sem o plugin o
`docker compose up` falha com `plugin "loki" not found`.

Para **só executar a plataforma** bastam Git, Docker e o plugin do Loki: cada `Dockerfile` instala
as dependências, compila o TypeScript e gera a imagem final só com o código compilado
e as dependências de produção.

**Espaço em disco:** reserve **25 a 30 GB livres**. As 5 imagens construídas ocupam de 312 a 375 MB
cada, mas o cache dos builds, as imagens de terceiros e os volumes crescem: o disco do Docker
Desktop (`docker_data.vhdx`) chegou a **45 GB** na máquina de desenvolvimento e encheu o `C:`.
Depois de construir imagens, rode `docker builder prune -f`. O arquivo VHDX não encolhe sozinho.

As portas `3000` a `3005` (serviços, governança e Grafana), `5432` a `5435` (bancos), `5672` e
`15672` (RabbitMQ), `9090` (Prometheus), `3100` (Loki), `16686` e `4318` (Jaeger) precisam estar
livres. Se alguma estiver ocupada, veja [Porta ocupada no host](#porta-ocupada-no-host).

| Para                                              | Precisa                                         |
| ------------------------------------------------- | ----------------------------------------------- |
| Executar a plataforma (`docker compose up -d`)    | Git, Docker e o plugin do Loki                  |
| Rodar a demonstração dos padrões (`npm run demo`) | **Node.js 22.12+**                              |
| Rodar os testes, a cobertura e o teste de carga   | **Node.js 22.12+** e Docker (para o PostgreSQL) |
| Desenvolver (`npm run dev` em cada serviço)       | **Node.js 22.12+** e Docker (bancos e RabbitMQ) |

Para conferir: `git --version`, `docker --version`, `docker compose version`,
`docker-compose --version`, `docker plugin ls` (o `loki` aparece habilitado) e `node -v`.

Com o Node instalado, rode `npm ci` uma vez na pasta de cada serviço (`servicos/<serviço>`) antes
de qualquer comando `npm run`.

---

## Como executar

```bash
git clone https://github.com/pedrodevroot/atv5.git
cd atv5
docker plugin install grafana/loki-docker-driver:3.7.11-amd64 --alias loki --grant-all-permissions   # só na primeira vez
docker compose up -d --build
```

Nada para configurar, além do plugin do Loki: usuários, senhas e nomes dos bancos têm valor padrão
no `docker-compose.yml`, e cada serviço, inclusive a governança, lê o seu
`servicos/<serviço>/.env.docker` (versionado, só com valores de desenvolvimento). O mesmo comando
funciona no Windows 10+ (PowerShell), no Ubuntu 24.04.3+ e em distribuições derivadas do Ubuntu.
Com o Compose antigo, o equivalente é `docker-compose up -d --build`; o recomendado é o plugin v2
(`docker compose`), que foi o testado.

> A ATVIV usava os mesmos nomes de container para os 9 primeiros. Se ela estiver no ar nesta
> máquina, pare-a antes (`docker compose down` na pasta dela). Os volumes `cinebridge-*-dados` dos
> bancos e do RabbitMQ têm os mesmos nomes e são reaproveitados: a ATVV não alterou nenhum esquema
> de banco (não há migração nova). Se o `docker compose up` reclamar da rede `cinebridge-net`
> (criada pela atividade anterior, com outro projeto do Compose), remova-a vazia com
> `docker network rm cinebridge-net`.

|                                            | Endereço                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------- |
| API (`cinebridge-api`)                     | http://localhost:3000                                                           |
| Documentação interativa (Swagger)          | http://localhost:3000/docs                                                      |
| `cinebridge-profissionais`                 | http://localhost:3001                                                           |
| `cinebridge-projetos`                      | http://localhost:3002                                                           |
| `cinebridge-notificacoes`                  | http://localhost:3003                                                           |
| `cinebridge-governanca`                    | http://localhost:3004                                                           |
| Grafana (dashboards)                       | http://localhost:3005 — usuário/senha `admin`/`admin`                           |
| Prometheus                                 | http://localhost:9090                                                           |
| Jaeger (traces)                            | http://localhost:16686                                                          |
| Loki (API de logs; consultar pelo Grafana) | http://localhost:3100                                                           |
| RabbitMQ (interface web)                   | http://localhost:15672 — usuário/senha `guest`/`guest`                          |
| RabbitMQ (AMQP)                            | localhost:5672                                                                  |
| `profissionais-db`                         | localhost:5432 — base `cinebridge_profissionais`, usuário/senha `profissionais` |
| `projetos-db`                              | localhost:5433 — base `cinebridge_projetos`, usuário/senha `projetos`           |
| `recomendacoes-db`                         | localhost:5434 — base `cinebridge_recomendacao`, usuário/senha `recomendacao`   |
| `notificacoes-db`                          | localhost:5435 — base `cinebridge_notificacoes`, usuário/senha `notificacoes`   |

O comando sobe **14 containers**: os 4 microsserviços, a governança, os 4 PostgreSQL, o RabbitMQ, o
Prometheus, o Grafana, o Loki e o Jaeger. Os bancos aceitam conexão do host só por `127.0.0.1`. Na
primeira subida cada serviço aplica as próprias migrações, e o `cinebridge-profissionais` cadastra
**10.000 profissionais** de demonstração (**9,4 s** medidos na ATVIV; desligável com
`SEED_AO_INICIAR=false` no `.env.docker` do profissionais). A API roda em cluster com 4 processos
(`WEB_CONCURRENCY`).

Medido no Windows 11 (Docker Desktop com 7,63 GiB para o Docker, Docker Engine 29.5.3, Compose
v5.1.4, Node 22):

| O quê                                           | Tempo / tamanho                                                                               |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Build sem cache das 5 imagens                   | **189 s**                                                                                     |
| `docker compose up -d --build` com cache        | **79 s**                                                                                      |
| Recriar só o api                                | **14 s**                                                                                      |
| Subida com imagens prontas, até todos saudáveis | **33 a 52 s** (na ATVIV, com 9 containers, eram 28 s)                                         |
| `docker compose down`                           | **12 a 13 s**                                                                                 |
| Imagens construídas (em disco)                  | **312 a 375 MB** (api 375, profissionais 318, projetos 313, notificações 313, governança 312) |

Na primeira vez entram também o download das imagens e o seed. O `docker compose up --wait` termina
quando os 13 containers com health check ficam `healthy`; o Loki, sem health check, só precisa
estar `running` (os outros serviços dependem dele com `service_started`).

### Porta ocupada no host

Todas as portas do host aceitam variável: `API_PORTA`, `PROFISSIONAIS_PORTA`, `PROJETOS_PORTA`,
`NOTIFICACOES_PORTA`, `PROFISSIONAIS_DB_PORTA`, `PROJETOS_DB_PORTA`, `RECOMENDACOES_DB_PORTA`,
`NOTIFICACOES_DB_PORTA`, `RABBITMQ_PORTA`, `RABBITMQ_UI_PORTA`, e, desde a ATVV, `GOVERNANCA_PORTA`,
`GRAFANA_PORTA`, `PROMETHEUS_PORTA`, `LOKI_PORTA`, `JAEGER_UI_PORTA` e `JAEGER_OTLP_PORTA`. Os
valores padrão estão no `.env.example` da raiz. Dentro da rede nada muda: todo banco continua na
porta 5432. A URL que o driver do Loki usa para entregar os logs acompanha a `LOKI_PORTA`; o
`LOKI_HOST` (padrão `localhost`) só precisa mudar se o daemon do Docker não alcançar o Loki por
`localhost`.

O caso mais comum é a 5432 ocupada (um PostgreSQL instalado no Windows) ou bloqueada no host. O
erro é `ports are not available: exposing port TCP 127.0.0.1:5432`, e a solução é trocar só a porta
do host do `profissionais-db` por qualquer porta livre (55432, 15432...):

```bash
cp .env.example .env               # PowerShell: Copy-Item .env.example .env
# no .env, troque para PROFISSIONAIS_DB_PORTA=55432
docker compose up -d --build
```

Ou só na sessão atual: `export PROFISSIONAIS_DB_PORTA=55432` (PowerShell:
`$env:PROFISSIONAIS_DB_PORTA='55432'`).

### Máquina com pouca memória

Medido com `docker stats` na stack de 14 containers (Windows 11, Docker Desktop com 7,63 GiB):

| Cenário                                                      | Total da stack        | `cinebridge-api` |
| ------------------------------------------------------------ | --------------------- | ---------------- |
| 4 processos no api, estável                                  | **1.883 a 2.083 MiB** | 535 MiB          |
| 4 processos, pico no arranque                                | **2.909 MiB**         | —                |
| 4 processos, pico sob carga                                  | **3.156 MiB**         | 1.100 MiB        |
| 2 processos, estável                                         | **1.504 MiB**         | 285 MiB          |
| 2 processos, pico sob carga                                  | **2.297 MiB**         | 648 MiB          |
| Demo da governança, com 3 réplicas sob carga (17 containers) | cerca de **4,4 GiB**  | —                |

O Grafana usou 560 a 613 MiB com volume novo. Cada **réplica do api** criada pela governança pesa
cerca de 0,5 a 0,6 GiB (620 MiB sob carga), porque cada processo carrega o cadastro de 28,3 MiB. Em
máquina com 8 GB de RAM ou menos:

- construa uma imagem por vez (`docker compose build cinebridge-profissionais`, depois
  `cinebridge-projetos`, `cinebridge-notificacoes` e `cinebridge-api`) e só então
  `docker compose up -d`;
- rode o api com 2 processos, com um arquivo `compose.leve.yml` ao lado do `docker-compose.yml`:

```yaml
services:
  cinebridge-api:
    environment:
      WEB_CONCURRENCY: 2
```

```bash
docker compose -f docker-compose.yml -f compose.leve.yml up -d
```

Para a [demonstração da governança](#demonstrar-a-governança-atvv) numa máquina pequena, a réplica
do api é a que mais pesa: restrinja `REGRA_ESCALA_SERVICOS` (variável do `.env.docker` da
governança, que o `compose.demo.yml` pode sobrescrever) a um serviço de fila, como
`cinebridge-projetos`.

No Windows, a VM do WSL guarda o cache de páginas dos builds e devolve pouca memória ao sistema.
`wsl -d docker-desktop -u root sh -c "sync; echo 1 > /proc/sys/vm/drop_caches"` libera esse cache
sem mexer nos containers.

### Conferir se subiu

```bash
docker compose ps                         # os 14: 13 (healthy) e o Loki running
curl http://localhost:3000/health         # no PowerShell use curl.exe
curl http://localhost:3001/health
curl http://localhost:3002/health
curl http://localhost:3003/health
curl http://localhost:3004/health         # a governança
docker compose logs -f                    # ou docker-compose logs -f
```

![docker compose ps com os 14 containers: 13 healthy e o Loki running](docs/prints/docker-compose-ps.png)

```json
{
  "status": "ok",
  "timestamp": "2026-11-22T12:00:00.000Z",
  "dependencias": { "postgres": "disponivel", "rabbitmq": "disponivel" }
}
```

Os quatro `/health` dos serviços de negócio respondem **200** com o PostgreSQL e o RabbitMQ
disponíveis e **503** quando qualquer um dos dois está fora. O da governança (porta 3004) tem o
mesmo formato, e as dependências dele são `rabbitmq`, `prometheus` e `docker`:

```json
{
  "status": "degradado",
  "timestamp": "2026-11-22T12:00:00.000Z",
  "dependencias": { "postgres": "disponivel", "rabbitmq": "indisponivel" }
}
```

Desde a ATVV cada linha de log é um JSON (ver [Logs estruturados](#logs-estruturados)): a mensagem
procurada está no campo `mensagem`. O `docker compose logs` continua funcionando junto com o driver
do Loki. Nos logs, cada serviço mostra as conexões com o banco e com o RabbitMQ:

| Serviço                    | O que procurar em `docker compose logs -f`                                                                                                                                                                                                         |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cinebridge-profissionais` | `Seed profissionais: 10000 registros`, `Conectado ao RabbitMQ em cinebridge-mq:5672`, `Consumindo a fila consulta-profissionais`                                                                                                                   |
| `cinebridge-projetos`      | `Conectado ao RabbitMQ em cinebridge-mq:5672`, `Consumindo a fila atualizacoes-projetos`                                                                                                                                                           |
| `cinebridge-notificacoes`  | `Conectado ao RabbitMQ em cinebridge-mq:5672`, `Consumindo a fila eventos-projetos`                                                                                                                                                                |
| `cinebridge-api`           | `Migrações aplicadas`, `Cluster iniciado`, `Consulta publicada na fila consulta-profissionais`, `Cache do cadastro aquecido pela fila consulta-profissionais`, `Consumindo a configuração dinâmica na fila governanca.cinebridge-api.<host>.<pid>` |
| `cinebridge-governanca`    | `Conectado ao RabbitMQ em cinebridge-mq:5672`, `Estado desejado da governança carregado` (só se houver estado salvo) e, a cada ação, uma linha `Auditoria: ...`                                                                                    |

Os três serviços novos também registram `Conectado ao PostgreSQL; migrações em dia`, e todos
terminam com `<serviço> ouvindo na porta <N>`.

### Testar pela API

- **Swagger** (http://localhost:3000/docs): abra a rota, clique em **Try it out**, preencha os
  campos e o corpo e clique em **Execute**. Os ids (`projetoId`, `equipeId`, `conviteId`) vêm nas
  respostas e são usados nas rotas seguintes.
- **[requests.http](requests.http)** (extensão REST Client do VS Code): o fluxo inteiro, na ordem,
  incluindo os exemplos da ATVII, da ATVIII, da ATVIV e da ATVV (os quatro `/health`, os serviços
  novos, a API de gerenciamento do RabbitMQ, e as métricas, os traces, os logs, os dashboards e a
  governança).

Os corpos prontos para copiar estão em [Endpoints](#endpoints). As datas dos projetos precisam
estar no futuro: a entrega não pode ter passado.

### Verificar o fluxo completo (etapa 7)

Com a stack no ar:

```bash
node scripts/verificar-stack.mjs
```

O script não precisa de `npm ci` e termina com código 0 se os 7 passos passarem: os quatro
`/health`, o `POST /projetos` no api, o cadastro no profissionais, o registro no projetos, os
avisos no notificações, um convite aceito percorrendo os quatro serviços e as filas na API de
gerenciamento do RabbitMQ. Na verificação final da ATVIV ele passou **7 de 7** com 2 e com 4
processos no api, depois dos testes de falha e depois de um `down`/`up`; na ATVV passou **7 de 7**
de novo, com a stack de 14 containers (Windows 11).

![Saída do verificar-stack.mjs com os 7 passos aprovados (captura da ATVIV)](docs/prints/verificar-stack.png)

O mesmo roteiro, à mão:

1. `POST http://localhost:3000/projetos` com o corpo **A**: responde 201 com as equipes sugeridas.
2. `GET http://localhost:3002/projetos/{projetoId}`: o projeto está no `cinebridge-projetos`, com
   status `CRIADO` e as métricas da rodada.
3. `GET http://localhost:3003/notificacoes?projetoId={projetoId}`: avisos nos canais `EMAIL` e
   `INTERNA` ("Projeto registrado" para o produtor e "Um produtor tem interesse no seu perfil" para
   cada profissional sugerido). Na verificação foram **38 avisos** (19 + 19) para 18 membros.
4. Aceite do diretor e resposta do convite (corpo **D** com `"aceito": true`): o produtor recebe
   "Convite aceito para DIRETOR" e `metricas.convites.aceitos` sobe no projetos.
5. Interface do RabbitMQ em http://localhost:15672 (`guest`/`guest`), aba **Queues and Streams**:
   as filas `consulta-profissionais`, `atualizacoes-projetos` e `eventos-projetos`, com a marca
   **D** (durável), 1 consumidor cada e as taxas de publicação e entrega.

![Filas duráveis na interface do RabbitMQ](docs/prints/rabbitmq-filas.png)

Na aba **Connections** aparecem as conexões AMQP de cada serviço: uma por processo do api (4) e uma
de cada serviço novo.

![Conexões dos serviços na interface do RabbitMQ](docs/prints/rabbitmq-conexoes.png)

A consulta de profissionais **não acontece a cada POST**. O api guarda o cadastro em cache por 60 s
e o recarrega em segundo plano: a consulta `listar-ativos` vai para a fila `consulta-profissionais`
na subida (uma por processo do api) e depois que o cache vence, quando a primeira requisição
seguinte responde com o cadastro em memória e dispara a recarga sem esperar por ela. Para ver a
troca de mensagens:

```bash
docker compose logs -f cinebridge-profissionais   # "Consulta de profissionais respondida (listar-ativos)"
docker compose logs -f cinebridge-api             # "Consulta publicada na fila consulta-profissionais"
```

ou, na interface do RabbitMQ, os gráficos da fila `consulta-profissionais`. Durante a consulta
aparece a fila de retorno `consulta-profissionais.resposta.<uuid>`, que some logo depois. Ela é
exclusiva da conexão do api, e por isso a interface a mostra como **não durável**.

Teste de falha (as mensagens esperam na fila durável):

```bash
docker compose stop cinebridge-projetos cinebridge-notificacoes
# POST /projetos: o api responde 201; atualizacoes-projetos fica com mensagens prontas e 0 consumidores
docker compose start cinebridge-projetos cinebridge-notificacoes
# as mensagens são consumidas, e o projeto e os avisos aparecem
```

### Verificar a observabilidade (ATVV)

Com a stack no ar:

```bash
node scripts/verificar-observabilidade.mjs
```

O script não precisa de `npm ci` e termina com código 0 se os 8 passos passarem: os cinco serviços
saudáveis; o `/metrics` em formato Prometheus em cada um, com as métricas comuns e as de domínio;
tráfego real (projetos de vários gêneros e estratégias, o mesmo corpo repetido para acertar o cache,
convites aceitos e recusados e uma equipe finalizada); o Prometheus coletando os 6 alvos e as
métricas de domínio coerentes com o tráfego; o Loki recebendo logs JSON com `correlacaoId` igual ao
`traceId`; o Jaeger com o trace ponta a ponta; o Grafana com as 3 fontes e os 3 dashboards
provisionados; e, por fim, cada painel dos três dashboards com dados (a consulta de cada painel é
executada no Prometheus e não pode voltar vazia). Na verificação final ele passou **8 de 8**
(Windows 11).

![Saída do verificar-observabilidade.mjs com os 8 passos aprovados](docs/prints/verificar-observabilidade.png)

O mesmo roteiro, à mão:

1. Prometheus (http://localhost:9090) → **Status** → **Targets**: os 6 alvos (`cinebridge-api`,
   `cinebridge-profissionais`, `cinebridge-projetos`, `cinebridge-notificacoes`,
   `cinebridge-governanca` e `rabbitmq`) em `UP`.
2. Grafana (http://localhost:3005, `admin`/`admin`) → **Dashboards** → pasta **CineBridge**: os três
   dashboards, provisionados sem nenhuma ação manual.
3. Jaeger (http://localhost:16686) → **Search** → serviço `cinebridge-api` → um `POST /projetos`:
   o trace mostra o api, o projetos e o notificações (e o profissionais, na consulta de cadastro).
4. Grafana → **Explore** → fonte **Loki** → `{servico="cinebridge-projetos"} | json`: abrir uma
   linha e clicar no link do `traceId` abre o trace no Jaeger.

Para seguir uma requisição do produtor de ponta a ponta, envie o `traceparent` (W3C) no `POST`
(o exemplo pronto é o `ATVV-10` do [requests.http](requests.http), com o trace id
`4bf92f3577b34da6a3ce929d0e0e4736`) e procure esse id no Jaeger
(`curl http://localhost:16686/api/traces/4bf92f3577b34da6a3ce929d0e0e4736`; no PowerShell use
`curl.exe`) e no Loki (`{servico=~".+"} |= "4bf92f3577b34da6a3ce929d0e0e4736"`). Sem o header, o
`correlacaoId` de qualquer linha de log é o trace id da requisição.

### Demonstrar a governança (ATVV)

As regras do enunciado esperam 5 e 10 minutos de medição e crescimentos de volume que demorariam
horas. O `compose.demo.yml` sobrescreve só as variáveis da governança, com janelas de 1 minuto e
limiares baixos, para as 4 ações acontecerem em minutos; os valores do enunciado continuam o padrão
do `.env.docker`:

```bash
docker compose -f docker-compose.yml -f compose.demo.yml up -d --wait
node scripts/verificar-governanca.mjs
```

| Variável (governança)                               | Padrão (`.env.docker`) | Demo (`compose.demo.yml`) |
| --------------------------------------------------- | ---------------------- | ------------------------- |
| `GOVERNANCA_INTERVALO_AVALIACAO_MS`                 | 30000                  | 10000                     |
| `REGRA_LATENCIA_LIMITE_S` e janela                  | 2 e 5m                 | 0.001 e 1m                |
| `REGRA_CACHE_JANELA` e `_CONSULTAS_MINIMAS`         | 5m e 20                | 1m e 5                    |
| `REGRA_CPU_ALTA_PERCENTUAL` e janela                | 70 e 10m               | 10 e 1m                   |
| `REGRA_CPU_BAIXA_PERCENTUAL` e janela               | 30 e 10m               | 5 e 1m                    |
| `REGRA_LOGS_CRESCIMENTO_BYTES` e `REGRA_LOGS_RETER` | 268435456 e 24h        | 1 e 1m                    |
| `REGRA_TRACES_CRESCIMENTO_BYTES`                    | 268435456              | 1                         |

O script não precisa de `npm ci` e gera a carga sozinho. Os 7 passos: o canal da governança até o
api (exchange, filas exclusivas e ligações); cache com acerto baixo (o TTL ou a capacidade sobem);
latência do recomendador principal acima do limite (a estratégia troca); cache com acerto alto (o
TTL desce); CPU alta (uma réplica nasce, e o Prometheus a encontra pelo DNS da rede) e CPU baixa (as
réplicas somem); volumes crescendo (rotação de logs e redução da amostragem de traces); e a
auditoria, na API, no Loki e nas métricas. Na verificação final ele passou **7 de 7** (Windows 11).
Numa rodada, os passos levaram 0,4 / 24,4 / 35,1 / 51,9 / 171,3 / 0,0 / 0,2 s.

![Saída do verificar-governanca.mjs com os 7 passos aprovados](docs/prints/verificar-governanca.png)

Tempos medidos de cada ação, a partir da subida da governança com o demo:

| Ação                                            | Quando aconteceu                         |
| ----------------------------------------------- | ---------------------------------------- |
| `rotacionar-logs` e `reduzir-amostragem-traces` | no primeiro ciclo                        |
| `aumentar-ttl-cache`                            | **41 s**                                 |
| `alternar-estrategia`                           | **91 s**                                 |
| `criar-replica`                                 | **101 s**                                |
| `reduzir-ttl-cache`                             | **171 s**                                |
| `remover-replicas`                              | cerca de **3 a 5 min** depois da criação |

Os limites de CPU do demo (10% para criar e 5% para remover) foram calibrados na verificação: com
2% a regra nunca removia as réplicas do api, porque o api parado (4 processos com métricas e
rastreamento) fica em 2,0% a 4,2% por container no `docker stats`. No `docker compose down`, o
SIGTERM da governança removeu as 3 réplicas vivas em **5,2 s**.

**O demo deixa estado para trás:** a estratégia principal trocada, o cache e a amostragem de traces
reduzida valem até o reset (a governança guarda o estado no volume, e o api guarda a configuração em
memória). Para voltar ao estado padrão, os comandos que o próprio script imprime no fim (iguais no
PowerShell):

```bash
docker compose -f docker-compose.yml -f compose.demo.yml rm -sf cinebridge-governanca
docker volume rm cinebridge-governanca-dados
docker compose restart cinebridge-api
docker compose up -d cinebridge-governanca
```

Ou, para recomeçar do zero, `docker compose down -v`. Atenção à memória: com réplicas sob carga a
stack chegou a cerca de 4,4 GiB (ver [Máquina com pouca memória](#máquina-com-pouca-memória)).

### Parar

```bash
docker compose down        # para os containers (a governança remove antes as réplicas que criou) e mantém os dados
docker compose down -v     # para e apaga os 10 volumes: bancos, filas, métricas, logs, traces, Grafana e governança
```

Se a governança for derrubada à força (por exemplo, `docker kill`), as réplicas ficam órfãs e
impedem o `down` de remover a rede. Remova-as e rode o `down` de novo:

```bash
docker rm -f $(docker ps -aq --filter label=cinebridge.governanca.replica=true)
# PowerShell: docker ps -aq --filter label=cinebridge.governanca.replica=true | ForEach-Object { docker rm -f $_ }
```

### Executar fora do Docker (desenvolvimento)

```bash
docker compose up -d --wait cinebridge-mq profissionais-db projetos-db recomendacoes-db notificacoes-db cinebridge-jaeger

cd servicos/cinebridge-profissionais
npm ci
cp .env.example .env       # PowerShell: Copy-Item .env.example .env
npm run dev                # http://localhost:3001; migrações e seed se o banco estiver vazio
```

Repita os três últimos comandos em `servicos/cinebridge-projetos` (porta 3002) e
`servicos/cinebridge-notificacoes` (porta 3003). No api:

```bash
cd servicos/cinebridge-api
npm ci
cp .env.example .env       # PowerShell: Copy-Item .env.example .env
npm run db:preparar        # só as migrações; o seed agora é do cinebridge-profissionais
npm run dev                # http://localhost:3000, recarrega ao salvar
```

Os `.env.example` apontam para `localhost` e para a porta do host de cada banco (5432 a 5435). O
`cinebridge-jaeger` recebe os traces em `localhost:4318` (já no `.env.example`); sem ele os serviços
funcionam e só não exportam traces. Fora do Docker os logs saem formatados pelo `pino-pretty`, como
antes, e não vão ao Loki.

A governança também roda fora do Docker (ela precisa do RabbitMQ e do Prometheus no ar):

```bash
docker compose up -d --wait cinebridge-prometheus
cd servicos/cinebridge-governanca
npm ci
cp .env.example .env       # PowerShell: Copy-Item .env.example .env
npm run dev                # http://localhost:3004
```

No `.env.example` da governança, `PROMETHEUS_URL` é `http://localhost:9090` e `DOCKER_SOCKET` fica
vazio: o padrão é `/var/run/docker.sock` no Linux e `//./pipe/docker_engine` no Windows.

---

## Os dez padrões de projeto

Precisa do **Node.js 22.12+**; não precisa de Docker nem de banco.

```bash
cd servicos/cinebridge-api
npm ci
npm run demo
```

Imprime as dez demonstrações: as quatro da ATVI, as três da ATVII e as três da ATVIII. Os
padrões continuam no `cinebridge-api`, e os caminhos da tabela são relativos a
`servicos/cinebridge-api/`. A ATVIV não acrescenta padrão novo: reaproveita o **Observer** nos
consumidores do RabbitMQ. A ATVV também não: o `ColetorMetricasNegocio` e o consumidor de
configuração são observadores (**Observer**), a troca da estratégia principal usa o **Strategy** e o
ajuste do cache age no `CacheDecorator` (**Decorator**).

| Padrão               | Onde está                                                      | O que a demonstração prova                                                                                                                                                                                                                                     | Teste                                                      |
| -------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| **Strategy**         | `src/application/strategies`                                   | Mesmo projeto e mesmo cadastro: cosseno escolhe Helena Técnica, colaborativa escolhe Marta Consagrada, regras de orçamento escolhem Caio Local                                                                                                                 | `demonstracao-strategy.test.ts`                            |
| **Template Method**  | `src/application/orchestration`                                | `OrquestradorPadrao` e `OrquestradorSubstituicao` executam as mesmas 7 etapas; falha na validação interrompe antes de buscar; sobrescrever `orquestrar()` é recusado                                                                                           | `demonstracao-template-method.test.ts`                     |
| **Observer**         | `src/application/observers` + `infrastructure/messaging`       | Um observador falha e e-mail, mensagem interna, auditoria e integração continuam; entrega assíncrona; observador lento não atrasa os demais. Na ATVIV, cada fila do RabbitMQ tem um `ConsumidorFila` (Sujeito) com observadores registrados nos serviços novos | `demonstracao-observer.test.ts`, `consumidor-fila.test.ts` |
| **Visitor**          | `src/application/visitors`                                     | Validação, compatibilidade e relatório sobre a mesma árvore; a árvore não muda; um visitante novo não exige alterar o domínio                                                                                                                                  | `demonstracao-visitor.test.ts`                             |
| **Prototype**        | `src/domain/entidades/projetos` + `application/prototipos`     | `clonar()` em cada subclasse de `Projeto` faz cópia profunda; modelos pré-configurados são clonados e ajustados; mexer no clone não altera o protótipo                                                                                                         | `demonstracao-prototype.test.ts`                           |
| **Factory Method**   | `src/application/familias/*/fabrica-*.ts`                      | `criarProjeto`, `criarValidador`, `criarRecomendador` e `criarNotificador` são abstratos em `FabricaProjeto`; cada subclasse decide a classe concreta                                                                                                          | `demonstracao-abstract-factory.test.ts`                    |
| **Abstract Factory** | `src/application/familias` + `sistema-recomendacao.ts`         | Mesmo cadastro e mesmos papéis: trocar a fábrica troca recomendação, validação e notificação; um tipo novo entra só com uma fábrica nova                                                                                                                       | `fabricas-projeto.test.ts` (integração)                    |
| **Adapter**          | `application/ports/adaptador-*` + `infrastructure/adaptadores` | O mesmo caso de uso funciona com 3 armazenamentos, 3 gateways e 3 cadastros; cada adaptador traduz formatos, unidades e status do seu sistema                                                                                                                  | `adapter.test.ts` (integração)                             |
| **Composite**        | `src/domain/entidades/servicos`                                | Serviço atômico e pacote respondem pela mesma interface; custo, prazo e validação descem a árvore; `Projeto` delega ao serviço principal                                                                                                                       | `composite.test.ts` (integração)                           |
| **Decorator**        | `src/application/strategies/decoradores`                       | Cache, auditoria e compressão em qualquer ordem, sem alterar o recomendador nem o `SistemaRecomendacao`; o ranking final é o mesmo do recomendador base                                                                                                        | `decorator.test.ts` (integração)                           |

A classe `SistemaRecomendacao` (`src/application/sistema-recomendacao.ts`) reproduz a API dos
diagramas das atividades — `definirEstrategia`, `executarRecomendacao`, `adicionarObservador`,
`notificarObservadores` e `configurarAdaptadores` —, unindo Strategy, Observer e Adapter; desde a
ATVII ela também identifica o tipo do projeto e escolhe a fábrica (teste
`sistema-recomendacao.test.ts`). A interface `RecomendacaoStrategy` dos diagramas é um apelido de
`EstrategiaRecomendacao`, e `executarRecomendacao` devolve um `ResultadoOrquestracao`, que contém as
equipes sugeridas.

---

## Tipos de projeto (ATVII)

Cada tipo de projeto é uma **família** de objetos criada pela sua fábrica:

| Tipo           | Projeto (Prototype)                              | Validador (Visitor)                                                              | Recomendador (Strategy)                                           | Avisos ao produtor (Observer)                 |
| -------------- | ------------------------------------------------ | -------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------- |
| `DOCUMENTARIO` | `ProjetoDocumentario`: tema, entrevistados       | erro sem entrevistado; alerta sem sonoplasta; alerta se a direção não entrevista | perfil com entrevista e pesquisa na direção, som direto reforçado | agenda de entrevistas, autorizações de imagem |
| `ANIMACAO`     | `ProjetoAnimacao`: técnica, softwares, quadros/s | erro sem `EFEITOS_VISUAIS`; alerta sem softwares; alerta se VFX não modela/anima | perfil com animação, modelagem 3D e os softwares do projeto       | softwares 3D, capacidade de renderização      |
| `PUBLICITARIO` | `ProjetoPublicitario`: marca, veiculação, peças  | erro sem meio de veiculação; alerta com prazo acima de 90 dias                   | perfil com decupagem, color grading, ritmo e trilha               | aprovação do cliente, briefing da marca       |
| `FICCAO`       | `ProjetoFiccao`: o projeto da ATVI               | alerta se a direção não dirige atores                                            | perfil com direção de atores e dramaturgia                        | leitura de roteiro, plano de filmagem         |

O relatório da animação também traz **métricas de renderização**: quadros a produzir, ritmo
diário, horas de render estimadas e custo de efeitos visuais por quadro.

Como as peças se ligam:

1. `CriarProjetoERecomendar` pede ao `RegistroFabricas` a fábrica do `tipoCaptacao` e cria o
   projeto com `fabrica.criarProjeto(dados)`.
2. `SistemaRecomendacao.criarEcossistema(projeto)` identifica o tipo, seleciona a fábrica e monta
   com ela o orquestrador, o validador, o recomendador e o notificador.
3. `OrquestradorEquipe` recebe a fábrica no construtor. Na etapa de validação aplica
   `fabrica.criarValidador()`; se o produtor não escolheu estratégia, ranqueia com
   `fabrica.criarRecomendador()`. O fluxo de 7 etapas da ATVI não mudou, e o código do
   orquestrador não cita nenhum tipo concreto (um teste confere isso).
4. Os eventos do projeto vão para os observadores da ATVI **e** para o notificador da fábrica; o
   relatório é feito pelo gerador da fábrica (`criarGeradorRelatorio`). Na ATVIV os avisos do
   notificador de cada tipo continuam no api (caixa local, `GET /mensagens/{id}`); os avisos
   genéricos da ATVI passaram para o `cinebridge-notificacoes`.
5. `CatalogoModelos` guarda protótipos prontos (`documentario-entrevistas`, `animacao-3d-curta`,
   `publicitario-digital`, `ficcao-longa`); um projeto novo pode nascer como clone de um modelo,
   com os ajustes do produtor.

Decisões de projeto (os motivos estão na [análise crítica](docs/analise-critica.md)):

- `FICCAO` foi mantido, com fábrica própria, para não quebrar o que a ATVI entregou;
- o clone ganha id novo e não herda as equipes do original;
- a estratégia escolhida pelo produtor prevalece sobre o recomendador do tipo;
- a fábrica fica fora da entidade `Projeto`, para preservar a inversão de dependência;
- as regras do tipo valem para rodadas completas e não bloqueiam a substituição de um único papel.

Para acrescentar um tipo (por exemplo, realidade virtual): crie a subclasse de `Projeto`, o
validador, o recomendador, o notificador e a fábrica, e registre a fábrica em
`criarRegistroFabricas` (`servicos/cinebridge-api/src/container.ts`). Orquestrador, `SistemaRecomendacao`, casos de uso e
repositórios não mudam; o teste `fabricas-projeto.test.ts` faz isso com uma fábrica criada só no
teste.

---

## Integrações, serviços e decoradores (ATVIII)

### Adapter: provedores externos

Os sistemas externos são **simulados**: nenhuma chamada sai para a Amazon, o Google, a Stripe, o
PagSeguro, o PayPal, o LinkedIn ou o Indeed. O provedor é escolhido por variável de ambiente, e
`SistemaRecomendacao.configurarAdaptadores(armazenamento, pagamento, profissional)` permite trocar
em tempo de execução.

| Família       | Variável                 | Valores                         | Padrão    | O que o adaptador traduz                                                                       |
| ------------- | ------------------------ | ------------------------------- | --------- | ---------------------------------------------------------------------------------------------- |
| Armazenamento | `ARMAZENAMENTO_PROVEDOR` | `s3`, `google-cloud`, `local`   | `s3`      | `Buffer` e metadados para `File` e chave; id com o esquema `s3://`, `gs://` ou `local://`      |
| Pagamento     | `PAGAMENTO_PROVEDOR`     | `stripe`, `pagseguro`, `paypal` | `stripe`  | Centavos (Stripe) ou reais; códigos de status de cada gateway para `APROVADO` e `CANCELADO`    |
| Profissionais | `PROFISSIONAIS_PROVEDOR` | `interno`, `linkedin`, `indeed` | `interno` | Formato do perfil, cargos, endossos, salário em centavos e escala de notas para `Profissional` |

Decisões de projeto:

- Tipos próprios, como `MetadadosArquivo`, substituem o `any` do diagrama, que a regra de lint do
  projeto proíbe. Os adaptadores devolvem `Promise`, como as outras portas.
- A API roda em vários processos, então os simuladores de arquivos e pagamentos guardam o estado no
  PostgreSQL (`objeto_externo` e `transacao_externa`). O `local` usa o diretório
  `ARMAZENAMENTO_LOCAL_DIR`.
- O `AdaptadorProfissional` fica por baixo do repositório resiliente, então cache e disjuntor
  continuam valendo. Desde a ATVIV o cadastro interno vem do `cinebridge-profissionais` pela fila
  `consulta-profissionais`, e o banco do api não tem mais a tabela `profissional`: o perfil de cada
  membro, interno ou externo (ids `linkedin:*` e `indeed:*`), fica congelado em
  `membro_equipe.profissional` no momento da gravação.
- Um papel só é pago uma vez por equipe, garantido por índice único. Se duas chamadas simultâneas
  cobrarem, a segunda é estornada e responde 409.
- Um pagamento só é consultado ou cancelado no provedor em que foi feito.

### Composite: hierarquia de serviços

`ServicoProjeto` é a interface comum, com `calcularCusto`, `listarSubservicos`, `obterPrazo` e
`validar`. `ServicoAtomico` é a folha e `PacoteServico` contém outros serviços, atômicos ou pacotes.
`Projeto.servicoPrincipal` é a fonte dos dados, e `calcularCustoTotal` delega a ele.

Decisões de projeto:

- `POST /projetos` aceita `requisitos`, como antes, ou `servicoPrincipal`, nunca os dois. `requisitos`
  vira um pacote simples com custo e prazo zerados, porque um papel com peso não tem preço. Assim a
  ATVI e a ATVII continuam funcionando; os projetos já gravados são convertidos pela migração.
- `requisitos` e `papeisObrigatorios` agora são derivados da árvore, então estratégias e visitantes
  não mudaram. Dois serviços podem ter o mesmo papel: a lista derivada traz o papel uma vez, com o
  maior peso.
- O prazo de um pacote é a **soma** dos prazos dos filhos, ou seja, considera execução em sequência.
- `ServicoAtomico` tem `peso` (padrão 1) além do pedido no enunciado, porque o ranking depende dele.
- O custo acima do orçamento ou o prazo acima do período viram erro antes da recomendação (422) e
  aparecem no relatório como `ESTRUTURA_SERVICOS`. A árvore aceita até 6 níveis de pacotes, com até
  50 serviços em cada um.

### Decorator: comportamentos transversais

`RecomendadorBase` guarda o fluxo comum das estratégias da ATVI, e `DecoradorRecomendacao` é a base
de `CacheDecorator`, `AuditoriaDecorator` e `CompressaoDecorator`. Todos implementam
`RecomendacaoStrategy`, sem alterá-la. `MontadorDecoradores` monta a pilha:

| Origem da pilha                         | Como definir                                                             | Observação                                                                    |
| --------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Política de configuração                | `DECORADORES=cache,auditoria,compressao`                                 | Padrão: vazio no código; `cache,auditoria,compressao` no `.env.docker` do api |
| Preferência do produtor, por requisição | Campo `decoradores` em `POST /projetos`, rodadas, modelos e substituição | Prevalece sobre a política; `[]` desliga                                      |

O primeiro item é aplicado primeiro e fica mais perto do recomendador. A ordem muda o comportamento:
em `cache,auditoria` a auditoria registra também os acertos do cache; em `auditoria,cache` registra
só as execuções reais.

- **Cache:** em memória, por processo. A chave considera as características do projeto (não o id),
  os parâmetros e os candidatos, então projetos iguais aproveitam o resultado e uma substituição, que
  exclui candidatos, não reaproveita um ranking antigo. Validade em `CACHE_RECOMENDACOES_TTL_MS` e
  limite em `CACHE_RECOMENDACOES_MAXIMO`. Desde a ATVV a governança pode mudar a validade e o
  limite em tempo de execução (ver [Governança autônoma](#governança-autônoma)).
- **Auditoria:** cada chamada vira uma entrada `RECOMENDADOR_EXECUTADO` em `GET /auditoria`, com
  estratégia, tempo de resposta, candidatos e resultado. Uma falha ao gravar não derruba a recomendação.
- **Compressão:** o ranking é guardado em gzip e descomprimido sob demanda. `RankingComprimido`
  informa `tamanhoOriginal`, `tamanhoComprimido` e a `carga` pronta para transmissão. A resposta HTTP
  da API continua em JSON sem compressão, porque o decorador atua na interface do recomendador.

---

## Containers e mensageria (ATVIV)

![Diagrama de implantação da ATVIV](docs/diagrama-4.png)

O monolito das atividades anteriores foi dividido em quatro microsserviços. Cada um tem a própria
pasta em `servicos/`, com `package.json`, `package-lock.json`, `Dockerfile`, `.env.docker` e
testes, e **só conhece o próprio banco**. Nenhum serviço chama outro por HTTP: toda conversa passa
pelo `cinebridge-mq`.

### Containers

| Container                  | Imagem                          | Porta (host) | Banco              | Papel                                                                                            |
| -------------------------- | ------------------------------- | ------------ | ------------------ | ------------------------------------------------------------------------------------------------ |
| `cinebridge-api`           | `cinebridge/api:atv5`           | 3000         | `recomendacoes-db` | recomendação e orquestração das ATVI–ATVIII; ponto de entrada REST                               |
| `cinebridge-profissionais` | `cinebridge/profissionais:atv5` | 3001         | `profissionais-db` | cadastro de profissionais, competências, avaliações, participações e disponibilidades; seed      |
| `cinebridge-projetos`      | `cinebridge/projetos:atv5`      | 3002         | `projetos-db`      | ciclo de vida, métricas e resultados de cada projeto; publica `eventos-projetos`                 |
| `cinebridge-notificacoes`  | `cinebridge/notificacoes:atv5`  | 3003         | `notificacoes-db`  | e-mails (simulados) e mensagens internas para produtores e profissionais; grava cada aviso       |
| `cinebridge-mq`            | `rabbitmq:3-management-alpine`  | 5672, 15672  | —                  | barramento de mensagens e interface de gerenciamento                                             |
| `profissionais-db`         | `postgres:15-alpine`            | 5432         | —                  | `profissional`, `competencia`, `avaliacao`, `participacao_projeto`, `disponibilidade`            |
| `projetos-db`              | `postgres:15-alpine`            | 5433         | —                  | `projeto`, `evento_projeto`                                                                      |
| `recomendacoes-db`         | `postgres:15-alpine`            | 5434         | —                  | as tabelas do api (projetos, equipes, convites, recomendações, auditoria...), sem `profissional` |
| `notificacoes-db`          | `postgres:15-alpine`            | 5435         | —                  | `notificacao`                                                                                    |

Todos ficam na rede `cinebridge-net` (`bridge`) e se encontram pelo nome do serviço. Dentro da rede
todo banco escuta na 5432; as portas 5432 a 5435 do diagrama são as do host. Cada banco tem um
volume nomeado, e o RabbitMQ também (`hostname: cinebridge-mq` fixo), para as mensagens
persistentes sobreviverem a um `down`/`up`. A ATVV acrescenta cinco containers, descritos em
[Observabilidade e governança](#observabilidade-e-governança-atvv).

### Filas

Todas usam a exchange padrão, com a routing key igual ao nome da fila, e são declaradas com as
mesmas opções por quem publica e por quem consome.

| Fila                                     | Quem publica                                                            | Quem consome (prefetch)        | Durável                                          | Confirmação                                |
| ---------------------------------------- | ----------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------ | ------------------------------------------ |
| `consulta-profissionais`                 | api (`listar-ativos`)                                                   | profissionais (4)              | sim                                              | publisher confirms; `ack` manual           |
| `consulta-profissionais.resposta.<uuid>` | profissionais, no `replyTo`                                             | api, na mesma conexão          | exclusiva; a interface a mostra como não durável | `correlationId` igual ao da consulta       |
| `atualizacoes-projetos`                  | api (`EncaminhadorEventosProjeto`)                                      | projetos (1, preserva a ordem) | sim                                              | publisher confirms; `ack` depois de gravar |
| `eventos-projetos`                       | projetos (`PROJETO_CRIADO`, `PROJETO_ATUALIZADO`, `PROJETO_FINALIZADO`) | notificações (10)              | sim                                              | publisher confirms; `ack` depois de gravar |

As mensagens são persistentes. A fila de retorno é criada pelo api a cada consulta e apagada logo
depois da resposta ou do prazo (`CADASTRO_TIMEOUT_MS`, 15 s). A fila `atualizacoes-projetos` não
está no enunciado: ela materializa a seta "Consulta indireta via MQ" do api para o projetos no
diagrama. A ATVV acrescenta a exchange `cinebridge.governanca`, usada pela governança para
publicar a configuração do api (ver [Governança autônoma](#governança-autônoma)).

### Fluxo de um `POST /projetos`

1. O api valida o projeto e o cria pela fábrica do tipo. O orquestrador pede candidatos ao cache do
   cadastro, alimentado pela fila `consulta-profissionais` (ver
   [Verificar o fluxo completo](#verificar-o-fluxo-completo-etapa-7)).
2. Na consulta, o `RespondedorConsultaProfissionais` do profissionais lê o `profissionais-db` e
   publica a resposta no `replyTo`, com o mesmo `correlationId`. Com 10 mil profissionais a resposta
   do `listar-ativos` tem **28,3 MiB** (9.491 perfis ativos) e chega em **1,5 a 3,8 s**, conforme o
   número de processos do api pedindo ao mesmo tempo.
3. O api ranqueia, monta as equipes, grava tudo no `recomendacoes-db` e responde **201**.
4. O evento `RECOMENDACAO_GERADA` vai para o barramento em memória da ATVI. O observador
   `EncaminhadorEventosProjeto` publica o evento, com um retrato do projeto, em
   `atualizacoes-projetos`.
5. O `RegistradorCicloVida` do projetos grava o registro e as métricas no `projetos-db` e publica
   `PROJETO_CRIADO` em `eventos-projetos`.
6. Os observadores `NotificadorEmail` e `NotificadorInterno` do notificações gravam os avisos no
   `notificacoes-db` e registram `E-mail enviado para <destinatário>: <assunto>`.

Um convite aceito segue o mesmo caminho a partir do passo 4, com `CONVITE_ACEITO`; o projetos
publica `PROJETO_ATUALIZADO` e o produtor recebe "Convite aceito para <papel>".

### Health checks

| Onde             | Comando no `docker-compose.yml`                         |
| ---------------- | ------------------------------------------------------- |
| 4 microsserviços | `curl -f http://localhost:<porta>/health`               |
| 4 bancos         | `pg_isready -h 127.0.0.1 -p 5432 -U postgres -d <base>` |
| `cinebridge-mq`  | `rabbitmq-diagnostics -q check_port_connectivity`       |

O `/health` de cada serviço confere o próprio PostgreSQL (`SELECT 1`) e o RabbitMQ (conexão e canal
abertos) e responde 200 ou 503, como em [Conferir se subiu](#conferir-se-subiu). O do api não depende
dos outros serviços, para que uma falha não derrube todos em cascata. Na verificação, parar o
`cinebridge-mq` levou os quatro a 503 em 3 s; ao subi-lo, os quatro voltaram a 200 em **11 s**, com
reconexão automática e os consumidores reassinados. Parar um banco levou só o seu serviço a 503. O
`depends_on` com `condition: service_healthy` faz cada serviço esperar o seu banco e o RabbitMQ, e o
api esperar também o profissionais.

### Entrega pelo menos uma vez e idempotência

Filas duráveis, mensagens persistentes, publisher confirms e `ack` manual garantem que nenhuma
mensagem confirmada se perde, mas permitem reentregas. Por isso os consumidores são idempotentes:

- o projetos guarda o id de cada atualização em `evento_projeto` e ignora a repetida, sem somar as
  métricas de novo (log `Atualização repetida; o evento de saída já foi publicado`);
- o notificações grava cada aviso com um índice único por evento, destinatário, canal e assunto, e
  só "envia" o e-mail se a linha for nova (log `E-mail já enviado antes ...; envio repetido ignorado`).

Demonstrado na verificação: com o projetos e o notificações parados, as mensagens ficaram na fila
(`ready=2`, 0 consumidores); uma delas foi publicada de novo, com o mesmo `messageId`, pela API de
gerenciamento. Ao religar os serviços, as 3 mensagens foram consumidas, o projeto ficou com
`recomendacoesGeradas: 1` e um único evento, e saíram exatamente **19** e-mails para o projeto, não 38.

### Limitação conhecida

Se o RabbitMQ ficar fora do ar **por mais de ~16 s**, um evento do api para o projetos se perde. O
`EncaminhadorEventosProjeto` faz 3 tentativas e desiste, com o log de erro
`Evento do projeto não foi encaminhado ao cinebridge-projetos`. O `POST /projetos` responde 201 (o
api recomenda com o cadastro que já tem em memória), mas aquele projeto não chega ao projetos nem às
notificações. A correção seria um outbox no api: gravar a mensagem no `recomendacoes-db`, na mesma
transação do projeto, e reenviá-la depois. Do projetos para o notificações esse outbox já existe:
o evento de saída fica em `evento_projeto` até ser confirmado.

### Dockerfiles

Os quatro seguem o roteiro do enunciado: `WORKDIR /usr/src/app`,
`COPY package.json package-lock.json ./`, `RUN npm install`, `COPY . .`, `EXPOSE <porta>` e
`CMD ["node", "dist/main.js"]`. São multi-stage: o estágio `build` compila o TypeScript com as
dependências de desenvolvimento, e a imagem final leva só `dist/` e as dependências de produção,
roda como o usuário `node` e instala o `curl` usado pelo health check. As migrações rodam dentro do
`main.js`, sem passo manual. O Dockerfile do `cinebridge-governanca` (ATVV) segue o mesmo roteiro,
com uma exceção: não usa `USER node` (ver [Limitações conhecidas](#limitações-conhecidas)).

> **Desvio do enunciado:** a imagem base é `node:22-alpine`, não `node:18-alpine`. As dependências
> de produção exigem Node 20 ou 22+ (`typeorm 1.1`, `@faker-js/faker 10`, o `find-my-way` do
> Fastify 5, o `thread-stream` do pino 10, `content-disposition 3`), o código usa
> `process.loadEnvFile` (Node 20.12+) e o Node 18 está sem suporte desde 30/04/2025. Voltar para o
> 18 exigiria rebaixar Fastify, TypeORM, pino, Vitest e ESLint e arriscaria o que as ATVI–ATVIII
> entregaram. O Node 22 é o mesmo do `.nvmrc`, dos `engines` e do CI.

Decisões de projeto:

- **Cache do cadastro alimentado pela fila.** O api não consulta o profissionais a cada
  recomendação: a resposta do `listar-ativos` tem 28,3 MiB, e repeti-la por requisição perderia o
  desempenho medido nas atividades anteriores. O cache dura 60 s no Docker e é recarregado em
  segundo plano, com o mesmo disjuntor e o mesmo resultado parcial da ATVI se o cadastro não
  responder.
- **Projetos dono do ciclo de vida.** O api encaminha cada evento de domínio com um retrato do
  projeto; o projetos calcula status (`CRIADO`, `EM_ANDAMENTO`, `FINALIZADO`) e métricas. O api
  funciona com o projetos fora do ar, e as mensagens esperam na fila.
- **Notificações só por `eventos-projetos`**, como no diagrama. Recomendação gerada e convite
  aceito chegam como `PROJETO_CRIADO` ou `PROJETO_ATUALIZADO`, com o motivo.
- **Perfil congelado na equipe.** `membro_equipe.profissional` guarda o perfil no momento da
  recomendação, então ler um projeto antigo não depende do profissionais.
- **Rede e exposição.** Uma rede `bridge` própria, sem `internal: true`, que impediria o acesso
  pelas portas publicadas (API, interface do RabbitMQ). Os bancos ficam presos em `127.0.0.1`.
- **Um `.env.docker` versionado por serviço**, usado no `env_file`, para `docker compose up -d`
  funcionar num clone novo sem copiar nada. Os `.env.example` servem para rodar fora do Docker.
- **Consumidores no mesmo processo** do servidor HTTP, assíncronos no event loop do Node.
- **Compose sem `name:` nem `version:`** no topo, para continuar aceito pelo `docker-compose`.
- **Seed de 10.000 profissionais**, como nas medições anteriores (`SEED_PROFISSIONAIS`).

---

## Observabilidade e governança (ATVV)

A plataforma passou a mostrar o que está acontecendo por dentro, em três pilares, e a agir sobre
isso:

| Pilar        | Como sai do serviço                                         | Para onde vai                                    | Onde ver                      |
| ------------ | ----------------------------------------------------------- | ------------------------------------------------ | ----------------------------- |
| **Métricas** | `GET /metrics` (formato Prometheus, `prom-client`)          | Prometheus, que coleta a cada 15 s               | Grafana, Prometheus (`:9090`) |
| **Logs**     | uma linha JSON por evento no stdout (`pino`)                | driver de logging do Docker, que empurra ao Loki | Grafana → Explore → Loki      |
| **Traces**   | spans do OpenTelemetry, com `traceparent` no HTTP e no AMQP | Jaeger, por OTLP HTTP (porta 4318)               | Jaeger (`:16686`), Grafana    |

As regras da governança são SLOs (objetivos de nível de serviço) com ação corretiva: cada uma mede
um SLI (indicador, como a latência média ou a taxa de acerto do cache) no Prometheus, compara com o
limite e, se ele for violado durante toda a janela, age sozinha.

### Containers da ATVV

Os cinco entram na rede `cinebridge-net`, com `restart: unless-stopped` e volume nomeado:

| Container               | Imagem                                     | Porta (host)                        | Volume                        | Papel                                                                                            |
| ----------------------- | ------------------------------------------ | ----------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------ |
| `cinebridge-prometheus` | `prom/prometheus:v3.16.0`                  | 9090                                | `cinebridge-prometheus-dados` | coleta os 4 serviços, a governança e o RabbitMQ (exporter embutido, porta 15692); guarda 15 dias |
| `cinebridge-grafana`    | `grafana/grafana:13.3.2`                   | 3005                                | `cinebridge-grafana-dados`    | 3 fontes de dados e 3 dashboards provisionados por arquivo                                       |
| `cinebridge-loki`       | `grafana/loki:3.7.11`                      | 3100                                | `cinebridge-loki-dados`       | recebe os logs pelo driver de logging; retenção de 7 dias; aceita pedidos de exclusão (ação 4)   |
| `cinebridge-jaeger`     | `jaegertracing/all-in-one:1.76.0`          | 16686 (interface), 4318 (OTLP HTTP) | `cinebridge-jaeger-dados`     | recebe os traces e os guarda em disco (Badger, 72 h)                                             |
| `cinebridge-governanca` | `cinebridge/governanca:atv5` (build local) | 3004                                | `cinebridge-governanca-dados` | consulta o Prometheus, aplica as 4 regras e age; estado e auditoria em `/dados`                  |

São **10 volumes** `cinebridge-*` no total (5 da ATVIV e 5 da ATVV). A observabilidade fora do ar
não derruba a plataforma: nenhum serviço de negócio depende do Prometheus, do Grafana ou do Jaeger
(eles só esperam o Loki iniciar, para os últimos logs chegarem na parada).

| Onde                    | Comando no `docker-compose.yml`              |
| ----------------------- | -------------------------------------------- |
| `cinebridge-prometheus` | `wget -qO- http://localhost:9090/-/ready`    |
| `cinebridge-grafana`    | `wget -qO- http://localhost:3000/api/health` |
| `cinebridge-jaeger`     | `wget -qO- http://localhost:14269/`          |
| `cinebridge-governanca` | `curl -f http://localhost:3004/health`       |
| `cinebridge-loki`       | nenhum (a imagem é distroless, sem shell)    |

### Métricas

Todas têm o prefixo `cinebridge_`, nomes em português, unidade no nome e o rótulo `servico`. O
Prometheus coleta pelo nome do serviço no DNS do Docker (`dns_sd_configs`), então as réplicas criadas
pela governança entram sozinhas. Comuns aos 5 serviços Node:

| Métrica                                                                  | Tipo      | O que mede                                                         |
| ------------------------------------------------------------------------ | --------- | ------------------------------------------------------------------ |
| `cinebridge_http_requisicoes_total`                                      | Counter   | requisições por método, rota e status (sem `/metrics` e `/health`) |
| `cinebridge_http_requisicao_duracao_segundos`                            | Histogram | tempo de resposta por rota                                         |
| `cinebridge_http_requisicao_tamanho_bytes`, `..._resposta_tamanho_bytes` | Histogram | tamanho do payload de entrada e de saída                           |
| `cinebridge_mensagens_publicadas_total`, `..._consumidas_total`          | Counter   | mensagens do RabbitMQ por fila ou exchange, tipo e resultado       |
| `cinebridge_mensagem_processamento_segundos`                             | Histogram | tempo de processamento de cada mensagem consumida                  |
| `nodejs_heap_size_used_bytes`, `process_cpu_seconds_total`, ...          | Gauge     | heap, CPU e memória do processo (métricas padrão do Node)          |

De domínio:

| Métrica                                                                    | Serviço       | O que mede                                                                             |
| -------------------------------------------------------------------------- | ------------- | -------------------------------------------------------------------------------------- |
| `cinebridge_profissionais_cadastrados`, `..._por_especialidade`            | profissionais | profissionais no banco, total e por especialidade                                      |
| `cinebridge_projetos_ativos` (por `genero`)                                | projetos      | projetos `CRIADO` ou `EM_ANDAMENTO`                                                    |
| `cinebridge_projetos` (por `genero` e `status`)                            | projetos      | distribuição dos projetos                                                              |
| `cinebridge_formacao_equipe_segundos_media`, `cinebridge_equipes_formadas` | projetos      | média de `finalizado_em − criado_em` dos projetos `FINALIZADO` e quantos são           |
| `cinebridge_receita_potencial_reais` (por `genero`)                        | projetos      | soma do `custoTotal` das equipes formadas                                              |
| `cinebridge_notificacoes_entregas_total` (por `canal` e `resultado`)       | notificações  | entregas `EMAIL`/`INTERNA`: `entregue`, `repetida` ou `falha`                          |
| `cinebridge_recomendacao_duracao_segundos` (por `estrategia`)              | api           | tempo de execução de cada algoritmo                                                    |
| `cinebridge_recomendacoes_geradas_total`, `cinebridge_convites_total`      | api           | recomendações por estratégia e convites `enviado`/`aceito`/`recusado`/`expirado`       |
| `cinebridge_cache_recomendacoes_consultas_total`, `..._entradas`           | api           | acertos e falhas do cache de recomendações e quantas entradas ele guarda               |
| `cinebridge_configuracao_*`                                                | api           | revisão, estratégia principal, TTL e capacidade do cache e amostragem de traces em uso |
| `cinebridge_recomendacao_precisao` (por `estrategia`)                      | api           | Precision@5 de cada estratégia                                                         |
| `cinebridge_container_cpu_percentual`, `..._memoria_bytes`                 | governança    | CPU (100 = um núcleo, como no `docker stats`) e memória de cada container              |
| `cinebridge_volume_dados_bytes`, `cinebridge_governanca_*`                 | governança    | tamanho dos volumes, avaliações, ações e réplicas da governança                        |

O api roda em cluster de 4 processos, e cada um tem o seu registro de métricas. O `/metrics` do api
pede ao processo primário, por IPC, o texto agregado dos 4 (`AggregatorRegistry` do `prom-client`),
então um `curl` devolve os totais somados; fora do cluster (`npm run dev`) devolve o registro local.
Os medidores de domínio lidos do banco consultam o PostgreSQL a cada coleta; se a consulta falhar,
mantêm o último valor, e o `/metrics` não responde 500 por causa do banco.

```bash
curl http://localhost:3001/metrics | grep cinebridge_profissionais
# PowerShell: curl.exe http://localhost:3001/metrics | Select-String cinebridge_profissionais
```

![Alvos coletados pelo Prometheus, todos UP](docs/prints/prometheus-alvos.png)

Medidos no Windows 11: o `/metrics` do api responde em **10 a 12 ms** (mediana) em repouso e em
**96 ms** (mediana) sob carga, com os 4 processos agregados. A precisão (Precision@5) é calculada
**uma vez por processo** do api, só no processo 1, numa amostra sintética pequena (2.000
profissionais e 10 projetos, com sementes fixas) e leva cerca de 2,5 a 2,9 s, sem bloquear a subida.
Valores medidos: cosseno **0,485**, colaborativa **0,803**, `regras-orcamento` **0,295** e
recomendador do tipo **0,515**.

### Logs estruturados

Cada serviço escreve **uma linha JSON por evento** no stdout. Exemplo do formato (os ids são
ilustrativos; o trace id é o do exemplo `ATVV-10` do [requests.http](requests.http)):

```json
{
  "nivel": "info",
  "timestamp": "2026-12-07T09:30:15.412Z",
  "servico": "cinebridge-projetos",
  "correlacaoId": "4bf92f3577b34da6a3ce929d0e0e4736",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
  "spanId": "7c1e9d2a5b3f4e60",
  "idRequisicao": "6f0c3a2e-1d54-4c8b-9a77-2b6f1e0d8c91",
  "status": "CRIADO",
  "eventoSaida": "PROJETO_CRIADO",
  "mensagem": "Ciclo de vida do projeto registrado"
}
```

(No arquivo real cada JSON ocupa uma linha só.)

| Campo do enunciado          | Campo no JSON  | Origem                                                                                      |
| --------------------------- | -------------- | ------------------------------------------------------------------------------------------- |
| timestamp                   | `timestamp`    | ISO 8601                                                                                    |
| nível de severidade         | `nivel`        | `trace`, `debug`, `info`, `warn`, `error` ou `fatal`                                        |
| nome do serviço             | `servico`      | `cinebridge-api`, `cinebridge-profissionais`, ...                                           |
| identificador de correlação | `correlacaoId` | trace id do OpenTelemetry do contexto ativo; o mesmo em todos os serviços de uma requisição |
| mensagem legível            | `mensagem`     | texto em português                                                                          |
| metadados adicionais        | demais campos  | `traceId`, `spanId`, `idRequisicao`, `fila`, `projetoId`, `rota`, `estrategia`, `err`, ...  |

`correlacaoId` e `idRequisicao` são coisas diferentes. O `correlacaoId` dos logs é o **trace id**,
então uma busca por ele traz as linhas do api, do projetos e das notificações da mesma requisição.
O `x-request-id` (opcional, enviado pelo produtor) aparece como `idRequisicao` e continua sendo o
`correlacaoId` da **auditoria** e dos envelopes das mensagens (`GET /auditoria`, contratos AMQP).
Fora de uma requisição ou mensagem (subida, varreduras periódicas) não há trace ativo e o
`correlacaoId` vai como `null`, para o campo estar sempre presente. Fora do Docker, em
desenvolvimento, as linhas saem formatadas pelo `pino-pretty`.

O driver de logging do Loki (`x-logging-loki`, no topo do `docker-compose.yml`) é aplicado aos 5
serviços Node; bancos, RabbitMQ e a observabilidade ficam com o driver padrão. Ele é não bloqueante
(`mode: non-blocking`), então um Loki fora do ar não trava os serviços, e promove `servico` e `nivel`
a rótulos. No Grafana (**Explore** → fonte **Loki**), duas consultas LogQL úteis:

```text
{servico="cinebridge-api"} | json | nivel="error"
{servico=~".+"} | json | correlacaoId="4bf92f3577b34da6a3ce929d0e0e4736"
```

O campo `traceId` das linhas vira um link para o trace no Jaeger.

![Logs dos serviços no Loki, pelo Grafana](docs/prints/grafana-loki-logs.png)

### Rastreamento distribuído

O trace id nasce no api (ou vem no `traceparent` do cliente, no padrão W3C) e atravessa os serviços
em dois transportes: no HTTP, pelo header `traceparent`; no RabbitMQ, pelo mesmo `traceparent` nos
`headers` AMQP de cada mensagem. Cada publicação cria um span `publicar <destino>`, e cada consumo,
um `processar <fila>` filho dele, então o `POST /projetos` aparece como **um único trace**. O
rastreamento é manual, com `@opentelemetry/api` (sem hooks de carregamento de módulos): hooks do
Fastify, spans de publicação e consumo e um span `recomendar <estratégia>`. O `/health` e o
`/metrics` não geram span. A amostragem é `ParentBased` sobre uma razão ajustável
(`RASTREAMENTO_AMOSTRAGEM`, padrão 1), e é essa razão que a ação 4 da governança reduz.

Os 11 spans de um `POST /projetos`, em 4 serviços (trace real da verificação):

| #   | Span                                           | Serviço                    |
| --- | ---------------------------------------------- | -------------------------- |
| 1   | `POST /projetos`                               | `cinebridge-api`           |
| 2   | `consultar consulta-profissionais`             | `cinebridge-api`           |
| 3   | `publicar consulta-profissionais`              | `cinebridge-api`           |
| 4   | `processar consulta-profissionais`             | `cinebridge-profissionais` |
| 5   | `publicar consulta-profissionais.resposta...`  | `cinebridge-profissionais` |
| 6   | `processar consulta-profissionais.resposta...` | `cinebridge-api`           |
| 7   | `recomendar regras-orcamento`                  | `cinebridge-api`           |
| 8   | `publicar atualizacoes-projetos`               | `cinebridge-api`           |
| 9   | `processar atualizacoes-projetos`              | `cinebridge-projetos`      |
| 10  | `publicar eventos-projetos`                    | `cinebridge-projetos`      |
| 11  | `processar eventos-projetos`                   | `cinebridge-notificacoes`  |

A consulta ao cadastro (spans 2 a 6) só aparece quando o cache do cadastro do api venceu, como
explicado em [Verificar o fluxo completo](#verificar-o-fluxo-completo-etapa-7).

![Trace de um POST /projetos no Jaeger, com 11 spans e 4 serviços](docs/prints/jaeger-trace.png)

### Dashboards

Em http://localhost:3005 (`admin`/`admin`), pasta **CineBridge**. Os três são provisionados por
arquivo (`observabilidade/grafana/dashboards/*.json`), com as fontes Prometheus, Loki e Jaeger
(`observabilidade/grafana/provisioning`); como a fonte da verdade é o arquivo, não são editáveis
pela interface. Um volume novo do Grafana provisionou as 3 fontes e os 3 dashboards sem ação manual.
Os três têm links entre si, e as variáveis (`servico`, `estrategia`, `genero`) filtram os painéis.

**Saúde Operacional** (`servico`; atualiza a cada 30 s): os limiares coloridos são o alerta visual.

| Painel                                                    | O que mostra                                    | Limiar (amarelo / vermelho)            |
| --------------------------------------------------------- | ----------------------------------------------- | -------------------------------------- |
| Latência HTTP p50, p90 e p99 por serviço                  | tempo de resposta dos serviços                  | 1 s / 2 s                              |
| Processamento de mensagens p50, p90 e p99 por serviço     | tempo para consumir cada mensagem               | 1 s / 2 s                              |
| p99 agora por serviço                                     | o p99 dos últimos 5 min                         | 1 s / 2 s                              |
| Taxa de erros HTTP e falhas no consumo de mensagens       | razão de respostas 5xx e de mensagens sem `ack` | 1% / 5%                                |
| Erro agora por serviço                                    | o erro dos últimos 5 min, com fundo colorido    | 1% / 5%                                |
| Requisições e mensagens por segundo; payload p90 por rota | tráfego e tamanho do payload                    | —                                      |
| CPU por container e CPU agora                             | CPU de cada container                           | 30% / 70% (limites da regra de escala) |
| Memória por container; heap usado por serviço             | memória e heap                                  | 512 MiB / 1 GiB (memória)              |
| Mensagens prontas e sem confirmação por fila              | fila acumulando no RabbitMQ                     | prontas: 10 / 100                      |
| Consumidores por fila                                     | consumidores de cada fila                       | vermelho com 0                         |
| Alvos coletados pelo Prometheus                           | `up` de cada alvo                               | vermelho com 0                         |
| Entregas por canal: avisos por minuto e % entregue        | notificações enviadas                           | —                                      |

![Dashboard Saúde Operacional](docs/prints/dashboard-saude-operacional.png)

Para ver o alerta, o limiar da fila foi forçado: com o `cinebridge-projetos` parado
(`docker compose stop cinebridge-projetos`) e alguns `POST /projetos`, a fila
`atualizacoes-projetos` acumulou até **150** mensagens e o painel ficou vermelho.

![Saúde Operacional com a fila atualizacoes-projetos em vermelho](docs/prints/dashboard-saude-operacional-alerta.png)

**Inteligência de Negócio** (`estrategia` e `genero`; atualiza a cada 1 min; últimas 24 h): cada
painel tem uma descrição dizendo como ler o número e que decisão ele apoia.

| Painel                                                          | O que mostra                                | Limiar                      |
| --------------------------------------------------------------- | ------------------------------------------- | --------------------------- |
| Recomendações geradas na última hora; por hora, por estratégia  | volume de recomendações                     | —                           |
| Taxa de aceitação de convites                                   | aceitos / (aceitos + recusados + expirados) | vermelho < 30%, verde ≥ 60% |
| Convites por resultado ao longo do tempo                        | `aceito`, `recusado`, `expirado`, `enviado` | —                           |
| Tempo médio de formação de equipes; equipes formadas            | média do projeto até a equipe fechada       | —                           |
| Distribuição de projetos por gênero; projetos ativos por gênero | projetos por gênero e quantos estão ativos  | —                           |
| Receita potencial (total e por gênero)                          | soma do custo das equipes formadas          | —                           |
| Profissionais cadastrados; por especialidade                    | tamanho e composição do cadastro            | —                           |

![Dashboard Inteligência de Negócio](docs/prints/dashboard-inteligencia-negocio.png)

**Evolução Dinâmica** (atualiza a cada 30 s): mostra o efeito de cada ação da governança, com
anotações (linhas verticais) nas ações da auditoria (Loki) e nas revisões de configuração aplicadas.

| Painel                                                               | O que mostra                                                      | Limiar          |
| -------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------- |
| Tempo médio de execução por algoritmo                                | latência de cada estratégia                                       | vermelho em 2 s |
| Estratégia principal em uso; recomendações por estratégia por minuto | a troca de estratégia e o tráfego que a acompanha                 | —               |
| Precisão@5 da estratégia principal; por estratégia                   | como a troca de algoritmo afetou a precisão (amostra sintética)   | —               |
| Latência média do `POST /projetos`                                   | o efeito das mudanças para o produtor                             | —               |
| Latência média da recomendação × taxa de acerto do cache             | como o cache reduziu a latência                                   | —               |
| Taxa de acerto do cache; TTL e capacidade do cache                   | a regra 2 agindo                                                  | 30% e 80%       |
| CPU média por serviço e réplicas                                     | a regra 3 agindo                                                  | 30% / 70%       |
| Volumes de logs e traces; amostragem de traces                       | a regra 4 agindo                                                  | —               |
| Ações da governança no período; log de auditoria                     | as ações contadas e o log (Loki), com link do `traceId` ao Jaeger | —               |

![Dashboard Evolução Dinâmica](docs/prints/dashboard-evolucao-dinamica.png)

Ajustes feitos nos dashboards durante a verificação, depois de ver as capturas:

- Saúde Operacional: os dois painéis de erro ganharam `axisSoftMax: 0.1` (com tudo em 0 o Grafana
  escalava o eixo até 10000% e as faixas de 1% e 5% sumiam); "p99 agora" e "Erro agora" filtram
  `>= 0` (um serviço sem requisição nos últimos 5 min dava `NaN` e o Grafana desenhava um bloco
  vazio); e "p99 agora" ganhou `displayName`, porque com um serviço só o bar gauge escondia o nome.
- Inteligência de Negócio: "Receita potencial por gênero" também ganhou `displayName`, pelo mesmo
  motivo.
- Evolução Dinâmica: o state timeline da estratégia principal passou a `color.mode: fixed` (com
  `thresholds` o Grafana 13 ignorava o mapeamento de valores e mostrava "-∞+"); e a tabela "Ações da
  governança no período" passou a contar as linhas de auditoria no Loki, porque `increase()` sobre
  `cinebridge_governanca_acoes_total` perde a primeira execução de cada série (a série nasce com 1).

### Governança autônoma

O `cinebridge-governanca` (TypeScript, com o mesmo ferramental dos outros serviços) é um laço de
controle: a cada **30 s** ele consulta o Prometheus pela API HTTP, avalia 4 regras (cada uma isolada
das outras, com `try/catch`) e age. Regra sem dados (serviço sem tráfego) não age. Coleta CPU e
memória de cada container pela API do Docker a cada 15 s e o tamanho dos volumes a cada 5 min. Uma
condição só vale se durou **toda** a janela (cobertura de pelo menos 90% das amostras), e não só
parte dela.

| Regra (nome)               | SLI                                                                      | SLO (gatilho), valores padrão                                 | Ação                                                                                                                                    | Como o serviço ajusta                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. `latencia-recomendador` | latência média do recomendador principal (`recomendador-*`)              | acima de **2 s** em todas as amostras de **5 min**            | `alternar-estrategia`: a estratégia principal passa a `regras-orcamento`, com auditoria                                                 | `SistemaRecomendacao.definirEstrategiaPrincipal`; a escolha explícita do produtor (`estrategia` no corpo) continua prevalecendo                        |
| 2. `cache-recomendacoes`   | taxa de acerto do `CacheRecomendacoes` em 5 min (mínimo de 20 consultas) | abaixo de **30%**; acima de **80%**                           | `aumentar-ttl-cache` (TTL × 2, até 600 s) e depois `aumentar-capacidade-cache` (× 2, até 5.000); `reduzir-ttl-cache` (TTL ÷ 2, até 5 s) | `CacheRecomendacoes.reconfigurar`; a validade é calculada na leitura, então reduzir o TTL vale na hora também para entradas antigas                    |
| 3. `escala-horizontal`     | CPU média do serviço (container original + réplicas)                     | acima de **70%** por **10 min**; abaixo de **30%** por 10 min | `criar-replica` (uma por vez, máximo 2 por serviço); `remover-replicas` (todas as extras)                                               | API do Docker: a réplica nasce do `inspect` do container original; intervalo mínimo de 10 min entre ações do mesmo serviço                             |
| 4. `volume-dados`          | crescimento do volume em 1 h (Loki e Jaeger)                             | acima de **256 MiB** em cada um                               | `rotacionar-logs` (pede ao Loki a exclusão dos logs com mais de 24 h); `reduzir-amostragem-traces` (razão ÷ 2, até 0,1)                 | API de exclusão do Loki; amostragem publicada ao api e aplicada ao amostrador da própria governança; o TTL e a manutenção do Badger compactam o Jaeger |

O 256 MiB, os tetos e os pisos do cache, o intervalo entre ações e o máximo de 2 réplicas não vêm do
enunciado: são decisões, todas ajustáveis por variável.

**Como a configuração chega ao api.** A governança publica um retrato **completo** da configuração
na exchange `topic` `cinebridge.governanca`, com a chave `configuracao.cinebridge-api` e publisher
confirms. Cada processo do api tem a sua **fila exclusiva**
(`governanca.cinebridge-api.<hostname>.<pid>`), então os 4 processos de cada instância (e as
réplicas) recebem a mesma mensagem. Uma revisão menor ou igual à atual é ignorada, o que torna a
aplicação idempotente na entrega pelo menos uma vez; se algum processo ficar atrasado
(`min(cinebridge_configuracao_revisao)` menor que a revisão desejada), a governança republica.

```json
{
  "id": "6c1f0e8a-3b2d-4d6e-9a41-0f5c7e2b9d13",
  "tipo": "CONFIGURACAO_ALTERADA",
  "versao": 1,
  "ocorridoEm": "2026-12-07T09:41:00.000Z",
  "origem": "cinebridge-governanca",
  "dados": {
    "revisao": 3,
    "estrategiaPrincipal": "regras-orcamento",
    "cache": { "ttlMs": 120000, "maximo": 500 },
    "rastreamento": { "amostragem": 1 },
    "regra": "latencia-recomendador",
    "motivo": "Latência média do recomendador principal acima de 2 s em todas as amostras de 5m (mínima 2,31 s)"
  }
}
```

(Exemplo do formato; os valores são ilustrativos.) O estado desejado fica em
`/dados/estado.json` (volume `cinebridge-governanca-dados`), gravado de forma atômica, e sobrevive
a reinícios.

**Auditoria.** Cada ação grava uma linha em `/dados/auditoria.jsonl`, devolvida por
`GET http://localhost:3004/auditoria?limite=20` (mais recentes primeiro), e um log `info` com
`auditoria: true`, que o Grafana usa como anotação. Exemplo do formato (valores ilustrativos):

```json
{
  "timestamp": "2026-12-07T09:41:00.000Z",
  "regra": "latencia-recomendador",
  "acao": "alternar-estrategia",
  "motivo": "Latência média do recomendador principal acima de 2 s em todas as amostras de 5m (mínima 2,31 s)",
  "medicao": { "valor": 2.31, "limite": 2, "janela": "5m", "amostras": 20 },
  "antes": { "estrategiaPrincipal": null },
  "depois": { "estrategiaPrincipal": "regras-orcamento" },
  "revisao": 3,
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

**Réplicas.** A governança inspeciona o container original (`cinebridge-<serviço>`) e cria
`cinebridge-<serviço>-replica-<n>` com a mesma imagem, variáveis, health check e driver de logging,
**sem porta no host**, na `cinebridge-net` e com o alias do serviço (por isso o DNS da rede e o
Prometheus a enxergam). Profissionais, projetos e notificações dividem as filas com o original
(consumidores concorrentes). Ao receber `SIGTERM` (`docker compose down`), a governança remove todas
as réplicas antes de sair (`stop_grace_period: 60s`); na subida, adota as réplicas que já existirem.

Parâmetros principais (variável e padrão, todos no
[`.env.docker` da governança](servicos/cinebridge-governanca/.env.docker)):

| Variável                                                           | Padrão                                             | Significado                                             |
| ------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------------- |
| `GOVERNANCA_INTERVALO_AVALIACAO_MS`                                | 30000                                              | intervalo entre avaliações das regras                   |
| `REGRA_LATENCIA_LIMITE_S`, `REGRA_LATENCIA_JANELA`                 | 2, 5m                                              | regra 1: limite e janela                                |
| `REGRA_LATENCIA_ESTRATEGIA_RAPIDA`                                 | `regras-orcamento`                                 | estratégia para a qual a regra 1 troca                  |
| `REGRA_CACHE_ACERTO_MINIMO`, `REGRA_CACHE_ACERTO_MAXIMO`           | 0.30, 0.80                                         | regra 2: limites da taxa de acerto                      |
| `REGRA_CACHE_TTL_MINIMO_MS`, `REGRA_CACHE_TTL_MAXIMO_MS`           | 5000, 600000                                       | piso e teto do TTL                                      |
| `REGRA_CPU_ALTA_PERCENTUAL`, `REGRA_CPU_BAIXA_PERCENTUAL`          | 70, 30                                             | regra 3: limites de CPU (janela de 10m)                 |
| `REGRA_REPLICAS_MAXIMAS`, `REGRA_ESCALA_SERVICOS`                  | 2, os 4 serviços                                   | máximo de réplicas e serviços escaláveis                |
| `REGRA_LOGS_CRESCIMENTO_BYTES`, `REGRA_LOGS_RETER`                 | 268435456 (256 MiB), 24h                           | regra 4: crescimento do Loki e idade dos logs excluídos |
| `REGRA_LOGS_SELETOR`                                               | `{servico=~".+",servico!="cinebridge-governanca"}` | logs que a rotação pode excluir                         |
| `REGRA_TRACES_CRESCIMENTO_BYTES`, `REGRA_TRACES_AMOSTRAGEM_MINIMA` | 268435456, 0.1                                     | regra 4: crescimento do Jaeger e piso da amostragem     |

### Limitações conhecidas

- **Sem balanceador de carga.** A réplica do api não recebe tráfego HTTP do host (ela não tem porta
  publicada); só atende pela rede interna. As réplicas de profissionais, projetos e notificações
  dividem o trabalho das filas de verdade.
- **Sem reversão automática** da estratégia principal nem da amostragem de traces. Depois da troca
  não há mais amostras do recomendador do tipo, e a regra 1 fica sem dados. O estado do demo
  persiste até o reset (ver [Demonstrar a governança](#demonstrar-a-governança-atvv)).
- **Plugin do Loki obrigatório**, instalado uma vez por máquina; sem ele os serviços Node não sobem.
- **422 "Pendentes" ao finalizar logo após responder um convite.** É anterior à ATVV: a confirmação
  é assíncrona pelo barramento em memória. Aguarde um instante e finalize de novo.
- **Réplicas herdam da imagem os rótulos `com.docker.compose.*`.** Quem identifica as réplicas é o
  rótulo `cinebridge.governanca.replica=true`, que é o que o comando de limpeza de órfãs usa.
- **A CPU medida pela governança diverge do `docker stats`** em cargas em rajada: a governança
  calcula a média entre duas coletas, feitas a cada 15 s.
- **O container da governança roda como root, com `/var/run/docker.sock` montado.** O socket dá
  controle total do daemon, e a ação 3 (criar e remover containers) exige a API do Docker.
- A precisão é calculada numa amostra sintética pequena, uma vez por processo do api.
- **Não executado no GitHub Actions nem num Ubuntu real:** a stack e o job do CI foram verificados
  só localmente, no Windows 11.

Decisões de projeto (as que afetam quem usa ou avalia a stack):

- **Logs pelo driver do Loki** (D1): é o que o enunciado pede ("driver de logging do Docker"). O
  custo é o plugin, instalado uma vez por máquina e no CI.
- **RabbitMQ pelo exporter embutido** (D2): o plugin oficial `rabbitmq_prometheus`, já presente na
  imagem, em `:15692/metrics/per-object`, sem exporter extra.
- **CPU e memória por container pela API do Docker** (D3): coletadas pela governança, no padrão do
  `docker stats` (100% = um núcleo), e expostas no `/metrics` dela.
- **Exchange `cinebridge.governanca` com uma fila exclusiva por processo** (D4): todo processo do api
  recebe a configuração, e a mensagem é um retrato completo com `revisao`, o que a torna idempotente.
- **"Recomendador principal" = o recomendador do tipo** (D5): o que o api usa quando o produtor não
  escolhe estratégia; a troca vai para `regras-orcamento`, e sem reversão automática.
- **Cache ajustado = `CacheRecomendacoes`** (D6), o Decorator da ATVIII.
- **Réplica sem porta no host, com alias na rede, até 2 por serviço** (D7).
- **Ação 4** (D8): o crescimento do Loki pede a exclusão dos logs antigos; o do Jaeger reduz a
  amostragem (`ParentBased`, traces inteiros deixam de ser gravados juntos) e deixa a compactação
  para o TTL e a manutenção do Badger.
- **`correlacaoId` dos logs = trace id** (D9): o `x-request-id` virou `idRequisicao`.
- **`/metrics` do api agrega os 4 processos do cluster** (D10), por IPC com o processo primário.
- **Rastreamento manual** (D11), com `@opentelemetry/api`, sem hooks de carregamento de módulos.
- **Métricas de negócio** (D12): contadores no api e medidores do projetos lidos do banco.
- **Precisão = Precision@5 numa amostra sintética** (D13), calculada uma vez por processo do api.
- **Portas e tags** (D14): governança 3004, Grafana 3005 (`admin`/`admin`), Prometheus 9090, Loki
  3100, Jaeger 16686 e 4318, todas com variável; tags de imagem fixadas, sem `latest`.
- **Governança em TypeScript** (D15), com Fastify (`/health`, `/metrics`, `/auditoria`), para seguir
  o lint, os testes e a cobertura do repositório (o enunciado permite um script simples).
- **Exemplos sem regra concreta no enunciado** (D16) (ligar e desligar o cache, nível de
  compressão) não viraram regras: só as 4 ações detalhadas.
- **`compose.demo.yml`** (D17): limiares e janelas curtos só para demonstrar; os valores do
  enunciado continuam o padrão.
- **Definições de negócio** (D18): receita potencial = soma do `custoTotal` das equipes formadas;
  tempo médio de formação = média de `finalizado_em − criado_em` dos projetos `FINALIZADO`;
  projetos ativos = status `CRIADO` ou `EM_ANDAMENTO`.
- **Volumes de Loki e Jaeger medidos por blocos ocupados em disco.** O `/system/df` do Docker soma o
  tamanho aparente, e o Badger do Jaeger pré-aloca arquivos esparsos (cerca de 2 GiB), então o
  volume aparecia parado em ~2,28 GB e o crescimento nunca passava do limite. Esses dois volumes são
  montados **só leitura** na governança (`/volumes`), e o tamanho é a soma dos blocos ocupados
  (`lstat().blocks × 512`, como o `du`). A métrica, a consulta e os limiares não mudaram; medido:
  6.000 spans de ~2 KB levaram o volume de 40 KiB para 26,3 MiB ocupados.
- **Seletor de logs da rotação preserva a auditoria.** O padrão `{servico=~".+"}` apagava também os
  logs de auditoria da própria governança (no demo sobraram 2 de 21 linhas); o seletor exclui o
  stream da governança, e a auditoria continua no Loki.
- **CPU do demo em 10% e 5%** (e não 2%), calibrada com o `docker stats` durante a carga.
- **Jaeger e Loki rodam com `user: '0'`**, para escrever no volume nomeado novo (o Badger do Jaeger
  não tem permissão com o usuário padrão). O Loki fica sem health check porque a imagem é
  distroless; os serviços dependem dele com `service_started`.
- **Governança como root**, por causa do socket do Docker (ver as limitações).

---

## Como executar os testes

Cada serviço tem os próprios testes. No api:

```bash
cd servicos/cinebridge-api
npm ci
cp .env.example .env      # PowerShell: Copy-Item .env.example .env
npm run db:up             # só o recomendacoes-db, em localhost:5434
npm test                  # todos
npm run test:unit         # só os unitários, sem banco
npm run test:int          # só os de integração com o PostgreSQL
npm run test:desempenho   # só os de desempenho com 10 mil profissionais
npm run coverage          # todos, reprovando abaixo de 80% de cobertura
```

Nos outros quatro (não precisam de banco nem de RabbitMQ):

```bash
cd servicos/cinebridge-profissionais    # ou cinebridge-projetos, cinebridge-notificacoes, cinebridge-governanca
npm ci
npm test
npm run coverage
```

São **1.654 testes automatizados** (medidos no Windows 11, Node 22), mais 1 teste da governança que
o Vitest pula no Windows. Os de integração do api rodam num schema separado (`teste_integracao`) e
não apagam os dados de desenvolvimento.

| Serviço                    | Testes                                   | Ferramenta              |
| -------------------------- | ---------------------------------------- | ----------------------- |
| `cinebridge-api`           | 668 unitários                            | Vitest + `app.inject()` |
| `cinebridge-api`           | 83 de integração                         | Vitest + PostgreSQL 15  |
| `cinebridge-api`           | 3 de desempenho com 10 mil profissionais | Vitest                  |
| `cinebridge-profissionais` | 196 unitários                            | Vitest                  |
| `cinebridge-projetos`      | 232 unitários                            | Vitest                  |
| `cinebridge-notificacoes`  | 171 unitários                            | Vitest                  |
| `cinebridge-governanca`    | 301 unitários (+ 1 pulado no Windows)    | Vitest                  |

O total por serviço é: api 754, profissionais 196, projetos 232, notificações 171 e governança 301,
que somam 1.654. O `npm run demo` do api também passou.

| Cobertura                                | Statements | Branches | Functions | Lines  |
| ---------------------------------------- | ---------- | -------- | --------- | ------ |
| api (unitários, integração e desempenho) | 99,02%     | 94,47%   | 98,98%    | 99,19% |
| profissionais                            | 98,47%     | 96,81%   | 97,00%    | 98,65% |
| projetos                                 | 98,94%     | 96,97%   | 98,38%    | 99,03% |
| notificações                             | 98,49%     | 95,72%   | 97,14%    | 98,60% |
| governança                               | 99,35%     | 96,71%   | 98,25%    | 99,66% |

O mínimo exigido é 80%. Os tempos de execução não foram medidos de novo na ATVV; na ATVIV, os
unitários do api levavam de 29 a 44 s, a integração ~22 s e a cobertura completa 66 s, e os dos
outros serviços, de 8 a 13 s. Em máquina com pouca memória livre, os unitários do api podem estourar
o tempo dos testes que montam o Fastify; com `npx vitest run --project unit --maxWorkers=3` eles
passam.

O workflow de CI (`.github/workflows/ci.yml`) roda lint, tipos, build e testes de **cada um dos 5
serviços** no **Ubuntu 24.04 e no Windows**, com Node 22 e 24; a integração do api com PostgreSQL e
a cobertura; e um job (`stack-docker`) que instala o plugin do Loki, sobe a stack inteira no Ubuntu
(`docker compose up -d --build --wait`) e roda os três scripts: `verificar-stack.mjs`,
`verificar-observabilidade.mjs` e, com o `compose.demo.yml`, `verificar-governanca.mjs`. Localmente,
os 1.654 testes, a stack e os três scripts foram executados no Windows 11, e o job `stack-docker`
foi reproduzido passo a passo, tudo com código 0. **O workflow ainda não foi executado no GitHub
Actions, e a stack não foi testada num Ubuntu real**: só a execução local no Windows 11.

| Comando                   | O que faz                                                                          |
| ------------------------- | ---------------------------------------------------------------------------------- |
| `npm run lint`            | ESLint sem nenhum warning (inclui regra que proíbe comentários e `any`) + Prettier |
| `npm run typecheck`       | TypeScript estrito no código e nos testes                                          |
| `npm run test:desempenho` | Cada estratégia ranqueia 10 mil profissionais para 6 papéis em menos de 2 s (api)  |
| `npm run perf`            | Teste de carga (ver [docs/desempenho.md](docs/desempenho.md)) (api)                |
| `npm run precisao`        | Precision@5 de cada estratégia, incluindo o recomendador de cada tipo (api)        |
| `npm run demo`            | As dez demonstrações dos padrões (api)                                             |

---

## Endpoints

Base do api: `http://localhost:3000` — todos também em http://localhost:3000/docs e em
[requests.http](requests.http) (extensão REST Client do VS Code), na ordem do fluxo. As rotas dos
serviços novos estão em [Serviços da ATVIV e RabbitMQ](#serviços-da-atviv-e-rabbitmq), e as da
observabilidade e da governança, em
[Rotas da observabilidade e da governança](#rotas-da-observabilidade-e-da-governança-atvv).

Em todo `POST` e `PATCH` o corpo é JSON (`Content-Type: application/json`). O header
`x-request-id` é opcional e vira o `correlacaoId` da auditoria; é aceito com até 64 caracteres
(letras, números, `.`, `_`, `:` e `-`). Fora disso a API gera um id novo e o devolve no mesmo
header. O header `traceparent` (W3C) também é opcional: se vier, o trace continua o do cliente. Nos
logs o `x-request-id` aparece como `idRequisicao`; o `correlacaoId` dos logs é o trace id.

### Projetos e recomendações

| Método  | URL                                                        | Corpo | Esperado |
| ------- | ---------------------------------------------------------- | ----- | -------- |
| `GET`   | `http://localhost:3000/estrategias`                        | —     | 200      |
| `POST`  | `http://localhost:3000/projetos`                           | **A** | 201      |
| `GET`   | `http://localhost:3000/projetos/{projetoId}`               | —     | 200      |
| `POST`  | `http://localhost:3000/projetos/{projetoId}/recomendacoes` | **B** | 201      |
| `GET`   | `http://localhost:3000/projetos/{projetoId}/recomendacoes` | —     | 200      |
| `POST`  | `http://localhost:3000/projetos/{projetoId}/reavaliacao`   | **C** | 200      |
| `PATCH` | `http://localhost:3000/projetos/{projetoId}/detalhes`      | **G** | 200      |

### Equipe e convites

| Método   | URL                                                                                         | Corpo | Esperado                    |
| -------- | ------------------------------------------------------------------------------------------- | ----- | --------------------------- |
| `POST`   | `http://localhost:3000/projetos/{projetoId}/equipes/{equipeId}/membros/DIRETOR/aceite`      | —     | 201, cria o convite         |
| `POST`   | `http://localhost:3000/convites/{conviteId}/resposta`                                       | **D** | 200                         |
| `DELETE` | `http://localhost:3000/projetos/{projetoId}/equipes/{equipeId}/membros/EDITOR`              | —     | 200, papel fica vago        |
| `POST`   | `http://localhost:3000/projetos/{projetoId}/equipes/{equipeId}/membros/EDITOR/substituicao` | **E** | 200                         |
| `POST`   | `http://localhost:3000/projetos/{projetoId}/equipes/{equipeId}/finalizacao`                 | —     | 200, após todos confirmarem |

Papéis aceitos na URL: `DIRETOR`, `DIRETOR_FOTOGRAFIA`, `SONOPLASTA`, `EDITOR`,
`ROTEIRISTA`, `EFEITOS_VISUAIS`.

Convites valem 72 h. Uma varredura a cada `CONVITES_VARREDURA_MS` (padrão 60 s) expira os
vencidos: o papel é liberado, produtor e profissional recebem aviso e uma nova rodada é feita só
para aquele papel, como numa recusa. Se a nova rodada não puder acontecer (por exemplo, sem
orçamento restante), a recusa fica registrada e o produtor recebe "Sem substituto automático para
o papel", com o motivo. Quando uma equipe é descartada (nova rodada, reavaliação significativa
ou formação de outra equipe), os convites pendentes dela são cancelados.

### Tipos e modelos de projeto

| Método | URL                                                         | Corpo | Esperado |
| ------ | ----------------------------------------------------------- | ----- | -------- |
| `GET`  | `http://localhost:3000/tipos-projeto`                       | —     | 200      |
| `GET`  | `http://localhost:3000/modelos-projeto`                     | —     | 200      |
| `POST` | `http://localhost:3000/modelos-projeto/{modeloId}/projetos` | **F** | 201      |

Modelos disponíveis: `documentario-entrevistas`, `animacao-3d-curta`, `publicitario-digital` e
`ficcao-longa`.

### Arquivos e pagamentos

| Método   | URL                                                                                       | Corpo | Esperado                   |
| -------- | ----------------------------------------------------------------------------------------- | ----- | -------------------------- |
| `POST`   | `http://localhost:3000/projetos/{projetoId}/arquivos`                                     | **H** | 201                        |
| `GET`    | `http://localhost:3000/projetos/{projetoId}/arquivos`                                     | —     | 200                        |
| `GET`    | `http://localhost:3000/projetos/{projetoId}/arquivos/conteudo?id={arquivoId}`             | —     | 200, conteúdo em base64    |
| `POST`   | `http://localhost:3000/projetos/{projetoId}/equipes/{equipeId}/membros/DIRETOR/pagamento` | —     | 201, após equipe formada   |
| `GET`    | `http://localhost:3000/projetos/{projetoId}/pagamentos/{pagamentoId}`                     | —     | 200                        |
| `DELETE` | `http://localhost:3000/projetos/{projetoId}/pagamentos/{pagamentoId}`                     | —     | 200, libera novo pagamento |

### Relatórios e consultas

| Método | URL                                                                       | Corpo | Esperado  |
| ------ | ------------------------------------------------------------------------- | ----- | --------- |
| `GET`  | `http://localhost:3000/projetos/{projetoId}/relatorio`                    | —     | 200       |
| `GET`  | `http://localhost:3000/projetos/{projetoId}/equipes/{equipeId}/relatorio` | —     | 200       |
| `GET`  | `http://localhost:3000/projetos/{projetoId}/auditoria`                    | —     | 200       |
| `GET`  | `http://localhost:3000/mensagens/produtor-1`                              | —     | 200       |
| `GET`  | `http://localhost:3000/health`                                            | —     | 200 / 503 |

### Serviços da ATVIV e RabbitMQ

Rotas de consulta dos serviços novos, úteis para conferir a etapa 7. Elas leem só o banco do
próprio serviço; o api nunca as chama.

| Método | URL                                                                        | Corpo | Esperado  |
| ------ | -------------------------------------------------------------------------- | ----- | --------- |
| `GET`  | `http://localhost:3001/health`                                             | —     | 200 / 503 |
| `GET`  | `http://localhost:3001/profissionais?papel=DIRETOR&limite=5`               | —     | 200       |
| `GET`  | `http://localhost:3001/profissionais/{profissionalId}`                     | —     | 200       |
| `GET`  | `http://localhost:3002/health`                                             | —     | 200 / 503 |
| `GET`  | `http://localhost:3002/projetos/{projetoId}`                               | —     | 200       |
| `GET`  | `http://localhost:3002/projetos?produtorId=produtor-1`                     | —     | 200       |
| `GET`  | `http://localhost:3003/health`                                             | —     | 200 / 503 |
| `GET`  | `http://localhost:3003/notificacoes?projetoId={projetoId}`                 | —     | 200       |
| `GET`  | `http://localhost:3003/notificacoes?destinatarioId=produtor-1&canal=EMAIL` | —     | 200       |
| `GET`  | `http://localhost:15672/api/queues` (Basic `guest`/`guest`)                | —     | 200       |
| `GET`  | `http://localhost:15672/api/queues/%2F/consulta-profissionais`             | —     | 200       |

`/health` responde 503 quando o PostgreSQL do serviço ou o RabbitMQ está fora. As rotas do
RabbitMQ são da API de gerenciamento; a interface web fica em http://localhost:15672.

### Rotas da observabilidade e da governança (ATVV)

Os quatro serviços e a governança expõem o `/metrics` em formato Prometheus; o `/health` e o
`/metrics` não geram métricas HTTP nem traces. As demais rotas são das ferramentas da stack, úteis
para conferir cada etapa (os exemplos prontos estão no [requests.http](requests.http), `ATVV-1` a
`ATVV-15`).

| Método | URL                                                                     | Corpo | Esperado                                       |
| ------ | ----------------------------------------------------------------------- | ----- | ---------------------------------------------- |
| `GET`  | `http://localhost:3000/metrics` (api, os 4 processos agregados)         | —     | 200, `text/plain` do Prometheus                |
| `GET`  | `http://localhost:3001/metrics` (profissionais)                         | —     | 200                                            |
| `GET`  | `http://localhost:3002/metrics` (projetos)                              | —     | 200                                            |
| `GET`  | `http://localhost:3003/metrics` (notificações)                          | —     | 200                                            |
| `GET`  | `http://localhost:3004/health`                                          | —     | 200 / 503 (`rabbitmq`, `prometheus`, `docker`) |
| `GET`  | `http://localhost:3004/metrics`                                         | —     | 200                                            |
| `GET`  | `http://localhost:3004/auditoria?limite=20`                             | —     | 200, ações mais recentes primeiro              |
| `GET`  | `http://localhost:9090/api/v1/targets`                                  | —     | 200, 6 alvos `up`                              |
| `GET`  | `http://localhost:9090/api/v1/query?query=up`                           | —     | 200                                            |
| `GET`  | `http://localhost:3005/api/search?type=dash-db` (Basic `admin`/`admin`) | —     | 200, os 3 dashboards                           |
| `GET`  | `http://localhost:16686/api/services`                                   | —     | 200                                            |
| `GET`  | `http://localhost:16686/api/traces/{traceId}`                           | —     | 200, spans de vários serviços                  |
| `GET`  | `http://localhost:3100/loki/api/v1/labels`                              | —     | 200                                            |

### Corpos

**A** — novo projeto (a resposta já traz as equipes sugeridas e o ranking por papel)

```json
{
  "titulo": "Vozes do Sertão",
  "produtorId": "produtor-1",
  "genero": "drama",
  "tipoCaptacao": "FICCAO",
  "duracaoMinutos": 95,
  "orcamento": 280000,
  "dataInicio": "2027-03-01T00:00:00.000Z",
  "dataEntrega": "2027-06-30T00:00:00.000Z",
  "localizacao": { "cidade": "São Paulo", "uf": "SP", "latitude": -23.5505, "longitude": -46.6333 },
  "requisitos": [
    { "papel": "DIRETOR", "peso": 10 },
    { "papel": "DIRETOR_FOTOGRAFIA", "peso": 8 },
    { "papel": "ROTEIRISTA", "peso": 7 },
    { "papel": "EDITOR", "peso": 6 },
    { "papel": "SONOPLASTA", "peso": 5 },
    { "papel": "EFEITOS_VISUAIS", "peso": 3 }
  ],
  "estrategia": "similaridade-cosseno"
}
```

`tipoCaptacao`: `DOCUMENTARIO`, `FICCAO`, `ANIMACAO` ou `PUBLICITARIO`. `estrategia` é
opcional: sem ela, orçamentos até R$ 50 mil usam `regras-orcamento` e os demais usam o
recomendador do tipo (`recomendador-ficcao`, `recomendador-documentario`, ...).

`detalhes` não existe na ficção e traz os atributos específicos dos outros tipos:

| Tipo           | `detalhes`                                                                 |
| -------------- | -------------------------------------------------------------------------- |
| `DOCUMENTARIO` | `{ "tema": "Rios do Cerrado", "entrevistados": ["Seu Tião"] }`             |
| `ANIMACAO`     | `{ "tecnica": "3D", "softwares": ["Blender"], "quadrosPorSegundo": 24 }`   |
| `PUBLICITARIO` | `{ "marca": "Café Serrano", "veiculacao": ["TV", "DIGITAL"], "pecas": 3 }` |

`tecnica`: `2D`, `3D` ou `STOP_MOTION`; `veiculacao`: `TV`, `DIGITAL` ou `CINEMA`;
`quadrosPorSegundo` padrão 24 e `pecas` padrão 1. Uma animação precisa ter `EFEITOS_VISUAIS` em
`requisitos`.

**B** — nova rodada com outra estratégia e parâmetros próprios (todos opcionais)

```json
{
  "estrategia": "filtragem-colaborativa",
  "parametros": {
    "topN": 5,
    "colaborativa": { "pesoPriori": 3 },
    "orquestracao": { "numeroSugestoes": 2 }
  }
}
```

**C** — reavaliação: acima de 15% de variação no orçamento ou no prazo a equipe é refeita

```json
{ "orcamento": 150000, "dataEntrega": "2027-07-31T00:00:00.000Z" }
```

**D** — resposta do profissional ao convite (recusa dispara nova rodada só para o papel)

```json
{ "aceito": true }
```

**E** — substituição, opcionalmente com outra estratégia

```json
{ "estrategia": "regras-orcamento" }
```

**F** — projeto a partir de um modelo (Prototype): título, produtor e datas são obrigatórios; os
demais campos do corpo **A** são opcionais e, quando enviados, ajustam o clone

```json
{
  "titulo": "Rios do Cerrado",
  "produtorId": "produtor-2",
  "dataInicio": "2027-03-01T00:00:00.000Z",
  "dataEntrega": "2027-06-30T00:00:00.000Z",
  "detalhes": { "tema": "Rios do Cerrado", "entrevistados": ["Seu Tião", "Dona Lia"] }
}
```

**G** — completa ou corrige os detalhes do tipo (mesclados aos atuais; só antes da equipe formada)

```json
{ "detalhes": { "entrevistados": ["Seu Tião", "Dona Lia"] } }
```

**H** — arquivo do projeto, em base64 (até cerca de 10 MB)

```json
{ "nome": "roteiro.txt", "tipoConteudo": "text/plain", "conteudoBase64": "Q2VuYSAx" }
```

**I** — no corpo **A** ou **F**, `servicoPrincipal` substitui `requisitos`; `decoradores` é opcional
também nos corpos **A**, **B**, **E** e **F**

```json
{
  "servicoPrincipal": {
    "nome": "Pós-produção",
    "subservicos": [
      { "nome": "Edição", "papel": "EDITOR", "custo": 20000, "prazoDias": 20, "peso": 6 },
      { "nome": "Mixagem de áudio", "papel": "SONOPLASTA", "custo": 10000, "prazoDias": 10 }
    ]
  },
  "decoradores": ["cache", "auditoria", "compressao"]
}
```

> Os `projetoId`, `equipeId` e `conviteId` são gerados pela API. O `POST /projetos`
> devolve `projeto.id` e `projeto.equipes[0].id`; o aceite devolve `convite.id`.

### Casos de erro

| Método   | URL                                                                                | Corpo                                       | Esperado                                   |
| -------- | ---------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------ |
| `GET`    | `http://localhost:3000/projetos/inexistente`                                       | —                                           | 404 `NAO_ENCONTRADO`                       |
| `POST`   | `http://localhost:3000/convites/inexistente/resposta`                              | **D**                                       | 404 `NAO_ENCONTRADO`                       |
| `POST`   | `http://localhost:3000/projetos`                                                   | `{ "titulo": "x" }`                         | 400 `REQUISICAO_INVALIDA`                  |
| `POST`   | `http://localhost:3000/projetos`                                                   | **A** com um campo a mais                   | 400 `REQUISICAO_INVALIDA`                  |
| `POST`   | `http://localhost:3000/projetos`                                                   | **A** com `"orcamento": 1e15`               | 400 `REQUISICAO_INVALIDA`                  |
| `POST`   | `http://localhost:3000/projetos`                                                   | **A** com `"estrategia": "aleatoria"`       | 400 `ESTRATEGIA_DESCONHECIDA`              |
| `POST`   | `http://localhost:3000/projetos`                                                   | **A** com `"orcamento": 1500`               | 422 `RESTRICAO_VIOLADA`                    |
| `POST`   | `http://localhost:3000/projetos`                                                   | **A** com `"dataEntrega"` antes do início   | 422 `VALOR_INVALIDO`                       |
| `POST`   | `http://localhost:3000/projetos`                                                   | documentário sem entrevistados              | 422 `RESTRICAO_VIOLADA`                    |
| `POST`   | `http://localhost:3000/projetos`                                                   | animação sem `EFEITOS_VISUAIS`              | 422 `RESTRICAO_VIOLADA`                    |
| `POST`   | `http://localhost:3000/projetos`                                                   | publicidade com `"veiculacao": ["RADIO"]`   | 422 `VALOR_INVALIDO`                       |
| `POST`   | `http://localhost:3000/projetos`                                                   | `detalhes` com campo que o tipo não tem     | 422 `VALOR_INVALIDO`                       |
| `POST`   | `http://localhost:3000/modelos-projeto/novela/projetos`                            | **F**                                       | 404 `NAO_ENCONTRADO`                       |
| `PATCH`  | `http://localhost:3000/projetos/{projetoId}/detalhes`                              | **G** depois da equipe formada              | 409 `TRANSICAO_INVALIDA`                   |
| `POST`   | `http://localhost:3000/projetos/{id}/equipes/{id}/membros/DIRETOR/aceite`          | repetido                                    | 409 `TRANSICAO_INVALIDA`                   |
| `POST`   | `http://localhost:3000/convites/{conviteId}/resposta`                              | repetido, vencido ou de equipe descartada   | 409 `TRANSICAO_INVALIDA`                   |
| `POST`   | `http://localhost:3000/projetos/{id}/equipes/{id}/finalizacao`                     | com papel sem confirmar                     | 422 `REGRA_VIOLADA`                        |
| `POST`   | `http://localhost:3000/projetos`                                                   | **A** com `requisitos` e `servicoPrincipal` | 422 `VALOR_INVALIDO`                       |
| `POST`   | `http://localhost:3000/projetos`                                                   | custo dos serviços acima do orçamento       | 422 `RESTRICAO_VIOLADA`                    |
| `POST`   | `http://localhost:3000/projetos`                                                   | prazo dos serviços acima do período         | 422 `RESTRICAO_VIOLADA`                    |
| `POST`   | `http://localhost:3000/projetos`                                                   | **A** com `"decoradores": ["magia"]`        | 400 `REQUISICAO_INVALIDA`                  |
| `POST`   | `http://localhost:3000/projetos/{id}/equipes/{id}/membros/DIRETOR/pagamento`       | equipe não formada ou papel já pago         | 409 `TRANSICAO_INVALIDA`                   |
| `GET`    | `http://localhost:3000/projetos/{id}/arquivos/conteudo?id={id de outro projeto}`   | —                                           | 404 `NAO_ENCONTRADO`                       |
| `GET`    | `http://localhost:3000/projetos/{id}/pagamentos/{id}`                              | pagamento feito em outro provedor           | 422 `REGRA_VIOLADA`                        |
| qualquer | com o PostgreSQL fora do ar                                                        | —                                           | 503 `SERVICO_INDISPONIVEL` + `retry-after` |
| qualquer | duas alterações simultâneas no mesmo projeto (após 6 novas tentativas automáticas) | —                                           | 409 `CONFLITO_CONCORRENCIA`                |

### Respostas de erro

```json
{
  "codigo": "REQUISICAO_INVALIDA",
  "mensagem": "A requisição não atende ao contrato esperado.",
  "detalhes": ["/orcamento: must be > 0"]
}
```

Erros de regra de negócio trazem só `codigo` e `mensagem`, por exemplo
`{ "codigo": "RESTRICAO_VIOLADA", "mensagem": "Animação exige o papel EFEITOS_VISUAIS." }`.

Quando o cadastro de profissionais está indisponível a recomendação **não falha**:
responde com `"parcial": true` e os motivos em `"avisos"`. Na ATVIV isso inclui o
`cinebridge-profissionais` ou o RabbitMQ fora do ar; se o api já tiver o cadastro em memória, ele
continua recomendando com esse cadastro.

### Validações

| Campo                              | Regra                                                                                                                                                                                        |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `titulo` · `genero` · `produtorId` | obrigatórios                                                                                                                                                                                 |
| `tipoCaptacao`                     | `DOCUMENTARIO`, `FICCAO`, `ANIMACAO` ou `PUBLICITARIO`                                                                                                                                       |
| `detalhes`                         | só os campos do tipo (tabela do corpo **A**); textos até 200 caracteres, listas até 50 itens, no máximo 20 campos                                                                            |
| `duracaoMinutos`                   | inteiro de 1 a 100.000                                                                                                                                                                       |
| `orcamento`                        | maior que zero, até 999.999.999.999 e suficiente para R$ 1.000 por papel                                                                                                                     |
| `dataInicio` · `dataEntrega`       | ISO 8601; entrega depois do início e ainda não vencida                                                                                                                                       |
| `localizacao.uf`                   | 2 letras; latitude e longitude em faixas válidas                                                                                                                                             |
| `requisitos`                       | de 1 a 6 papéis, sem repetir; peso entre 0 (exclusivo) e 10                                                                                                                                  |
| `estrategia`                       | uma das listadas em `GET /estrategias` ou o recomendador do tipo                                                                                                                             |
| `parametros`                       | números de 0 a 1.000.000; `topN` de 1 a 100; `numeroSugestoes` de 1 a 10; `scoreMinimo` até 1; `mediaPriori` de 1 a 5; `limiteOrcamentoReduzido` e `custoMinimoPorPapel` até 999.999.999.999 |
| `reavaliacao`                      | ao menos um campo; `limiar` entre 0 e 1                                                                                                                                                      |
| campos desconhecidos               | recusados com 400 `REQUISICAO_INVALIDA`                                                                                                                                                      |

---

## Arquitetura

Quatro serviços independentes, cada um com seu banco, ligados só pelo RabbitMQ, mais a governança
(ATVV), que observa todos pelo Prometheus e pela API do Docker:

```
docker-compose.yml     os 14 containers, a rede cinebridge-net e os volumes
compose.demo.yml       limiares e janelas curtos da governança, só para demonstrar (ATVV)
.env.example           portas do host (copiar para .env só para trocá-las)
docker/postgres/init/  script que cria a base e o usuário de cada serviço
observabilidade/       configuração da stack da ATVV
  prometheus/          prometheus.yml
  loki/                loki-config.yaml
  grafana/provisioning/  fontes de dados e provedor dos dashboards
  grafana/dashboards/    os 3 dashboards em JSON
scripts/
  verificar-stack.mjs          verificação ponta a ponta da etapa 7
  verificar-observabilidade.mjs  métricas, logs, traces e dashboards (ATVV)
  verificar-governanca.mjs     as 4 ações da governança, com o compose.demo.yml (ATVV)
servicos/
  cinebridge-api/            recomendação e orquestração (ATVI a ATVIII)
  cinebridge-profissionais/  cadastro de profissionais
  cinebridge-projetos/       ciclo de vida e métricas dos projetos
  cinebridge-notificacoes/   e-mails e mensagens internas
  cinebridge-governanca/     regras de evolução autônoma (ATVV)
```

Em cada serviço, camadas com inversão de dependência. O domínio não conhece Fastify, TypeORM nem
`amqplib`; a aplicação depende só de portas (interfaces); a composição é explícita em
`src/container.ts`. No api:

```
servicos/cinebridge-api/src/
  domain/              entidades, value objects, eventos tipados, interface Visitavel
    entidades/projetos/  subclasses de Projeto com clonar() (Prototype)
    entidades/servicos/  ServicoProjeto, ServicoAtomico e PacoteServico (Composite)
  application/
    ports/             interfaces que a aplicação exige (repositórios, Sujeito, canais, adaptadores)
    strategies/        Strategy e RecomendadorBase
      decoradores/     Decorator: cache, auditoria, compressão e montador da pilha
    orchestration/     Template Method (recebe a FabricaProjeto)
    observers/         Observer, incluindo o EncaminhadorEventosProjeto (ATVIV)
    visitors/          Visitor
    familias/          Abstract Factory e Factory Method: uma pasta por tipo de projeto
    prototipos/        catálogo de modelos clonáveis (Prototype)
    use-cases/         um caso de uso por ação da API, e a aplicação da configuração dinâmica (ATVV)
  contratos/           formato das mensagens trocadas com os outros serviços (inclui a configuração dinâmica da ATVV)
  infrastructure/      TypeORM, cache resiliente, EventEmitter, canais de saída, varredura, pino
    adaptadores/       Adapter: um adaptador por provedor
    externos/          sistemas externos simulados
    mensageria/rabbitmq/  conexão, publicador confirmado, cliente RPC, verificador do RabbitMQ e consumidor da configuração dinâmica
    observabilidade/   logs (pino), métricas e rastreamento (cópia idêntica nos 5 serviços)
    metricas/          métricas próprias do api: negócio, cache, configuração e precisão
  api/                 rotas Fastify, schemas TypeBox, apresentação e erros
  container.ts         composition root
  main.ts              aplica as migrações e inicia o cluster
  cluster.ts           vários processos Node atrás da mesma porta
```

Nos três serviços novos, a mesma divisão em tamanho menor:

```
servicos/cinebridge-projetos/src/
  domain/              ciclo de vida e métricas (funções puras)
  application/         RegistradorCicloVida (observador da fila) e saúde
    ports/             repositório, observador de mensagem, verificador de dependência
  contratos/           cópias idênticas dos contratos de mensagem
  infrastructure/
    banco/             pool do pg, migrações e repositório
    mensageria/        conexão, ConsumidorFila (Sujeito) e publicador confirmado
    observabilidade/   logs, métricas e rastreamento (ATVV; cópia idêntica)
    metricas/          métricas de domínio do serviço (ATVV)
  api/                 rotas Fastify de consulta e /health
  container.ts  main.ts
```

A governança (`servicos/cinebridge-governanca/src`) segue a mesma divisão:

```
domain/regras/         as 4 regras como funções puras de decisão (latência, cache, escala, volumes)
application/           motor-governanca (um ciclo: republicação e as 4 regras), consultas PromQL,
                       coletor de recursos e as portas
  ports/               Prometheus, publicação, réplicas, rotação de logs, auditoria, estado
contratos/             cópias idênticas dos contratos (inclui configuracao-dinamica.ts, igual ao do api)
infrastructure/
  prometheus/ docker/ loki/   clientes HTTP (o do Docker fala pelo socket)
  estado/ auditoria/          estado desejado e auditoria em arquivo, no volume /dados
  mensageria/ observabilidade/ metricas/ volumes/ agendamento/
app.ts                 GET /health, /metrics e /auditoria (em api/, o tratador de erros)
container.ts  main.ts  config.ts
```

O barramento em memória da ATVI continua no api, entre os casos de uso e os observadores. Para
falar com os outros serviços, um observador novo (`EncaminhadorEventosProjeto`) publica no
RabbitMQ, e a fonte do cadastro passou a ser um cliente RPC da fila `consulta-profissionais`, sem
alterar casos de uso, estratégias nem o orquestrador. Os módulos de mensageria, de observabilidade e
os contratos são copiados de forma idêntica entre os serviços que os usam.

---

## Requisitos atendidos

### ATVI

| Requisito                                                                                        | Onde                                                                    | Teste                                                                   |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| RF01 projeto com gênero, duração, orçamento, entrega, captação, local e papéis com peso          | `domain/entidades/projeto.ts`, `api/schemas`                            | `projeto.test.ts`, `rotas.test.ts`                                      |
| RF02 profissional com histórico, avaliações, especialidades, preço, agenda, local e competências | `domain/entidades/profissional.ts`                                      | `profissional.test.ts`, `repositorios.test.ts`                          |
| RF03 ranking por papel respeitando orçamento e prazo                                             | `strategies/ranqueador.ts`, `filtros-candidato.ts`                      | `contrato-estrategias.test.ts`                                          |
| RF04 uma ou mais sugestões de equipe                                                             | `orchestration/orquestrador-padrao.ts`                                  | `orquestrador-padrao.test.ts`                                           |
| RF05 aceitar, rejeitar e substituir membros                                                      | `use-cases/casos-equipe.ts`, `domain/entidades/equipe.ts`               | `equipe.test.ts`, `rotas.test.ts`                                       |
| RF06 substituição refaz só o papel afetado                                                       | `orchestration/orquestrador-substituicao.ts`                            | `orquestrador-substituicao.test.ts`                                     |
| RF07 reavaliação completa quando orçamento/prazo mudam muito                                     | `Projeto.solicitarReavaliacao`, `ReavaliarProjeto`                      | `projeto.test.ts`, `rotas.test.ts`                                      |
| RF08 profissionais avisados do interesse do produtor                                             | `observers/compositor-notificacoes.ts`                                  | `observadores.test.ts`                                                  |
| RF09 produtor avisado de aceite, recusa e convite expirado                                       | `observers/compositor-notificacoes.ts`                                  | `observadores.test.ts`, `expiracao-convites.test.ts`                    |
| RF10 recusa atualiza a composição e gera nova rodada                                             | `observers/atualizador-composicao.ts`                                   | `atualizador-composicao.test.ts`, `robustez.test.ts`                    |
| RF11 composição final registrada e publicada para projetos e financeiro                          | `FinalizarEquipe`, `observers/publicador-integracao.ts`                 | `api-fluxo.test.ts`                                                     |
| RF12 estratégia dinâmica, na criação ou pelo produtor                                            | `strategies/registro-estrategias.ts`, `sistema-recomendacao.ts`         | `demonstracao-strategy.test.ts`                                         |
| RF13 validação, compatibilidade e relatório                                                      | `application/visitors`                                                  | `demonstracao-visitor.test.ts`, `visitantes.test.ts`                    |
| RF14 endpoint que recebe o projeto e devolve a equipe com notificações e auditoria               | `POST /projetos`                                                        | `rotas.test.ts`, `api-fluxo.test.ts`                                    |
| RNF01 menos de 2 s com 10 mil profissionais                                                      | cache do cadastro, ranqueador com top-N parcial                         | `estrategias.desempenho.test.ts`, [desempenho](docs/desempenho.md)      |
| RNF02 pelo menos 100 requisições simultâneas                                                     | `cluster.ts`, pool repartido                                            | [desempenho](docs/desempenho.md): 100 simultâneas, 0 erros              |
| RNF03 precisão mensurável e algoritmo parametrizável                                             | `strategies/parametros-recomendacao.ts`, `avaliacao/precisao.ts`        | `precisao.test.ts`, `npm run precisao`                                  |
| RNF04 ações registradas em logs estruturados                                                     | `observers/auditoria-recomendacao.ts`, tabela `auditoria`, pino em JSON | `observadores.test.ts`, `GET /auditoria`, `robustez.test.ts`            |
| RNF05 tolerância a falhas com resultado parcial                                                  | `repositorio-profissionais-resiliente.ts`, `resiliencia/disjuntor.ts`   | `resiliencia.test.ts`                                                   |
| RNF06 camadas, inversão de dependência e injeção explícita                                       | `application/ports`, `container.ts`                                     | `barramento-container.test.ts`                                          |
| RNF07 eventos em memória substituíveis por fila                                                  | porta `Sujeito`, `barramento-eventos-memoria.ts`; na ATVIV, RabbitMQ    | `demonstracao-observer.test.ts`, `encaminhador-eventos-projeto.test.ts` |
| RNF08 Node LTS, TypeScript estrito, Fastify, PostgreSQL, TypeORM                                 | `package.json`, `tsconfig.json`                                         | CI                                                                      |
| RNF09 testes por padrão e cobertura acima de 80%                                                 | `tests/`                                                                | `npm run coverage` (99,08% das linhas no api)                           |
| RNF10 Windows 10+ e Ubuntu 24.04+                                                                | scripts sem bash, `.gitattributes`                                      | CI em `ubuntu-24.04` e `windows-latest`                                 |

### ATVII

| Tarefa do enunciado                                                                                    | Onde                                                       | Teste                                                                   |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- | ----------------------------------------------------------------------- |
| Análise de rigidez, fragilidade e imobilidade do código da ATVI                                        | [docs/analise-critica.md](docs/analise-critica.md)         | —                                                                       |
| 1. Hierarquia de `Projeto` com `clonar()` de cópia profunda (Prototype)                                | `domain/entidades/projeto.ts`, `domain/entidades/projetos` | `demonstracao-prototype.test.ts`, `catalogo-modelos.test.ts`            |
| 2. `FabricaProjeto` e fábricas de documentário, animação e publicidade (Factory Method)                | `application/familias`                                     | `demonstracao-abstract-factory.test.ts`                                 |
| 3. `OrquestradorEquipe` recebe a fábrica no construtor e não tem condicionais por tipo                 | `orchestration/orquestrador-equipe.ts`                     | `demonstracao-abstract-factory.test.ts`, `fabricas-projeto.test.ts`     |
| 4. `SistemaRecomendacao` identifica o tipo e usa a fábrica para criar o ecossistema (Abstract Factory) | `application/sistema-recomendacao.ts`                      | `sistema-recomendacao.test.ts`, `demonstracao-abstract-factory.test.ts` |
| 5. Integração: trocar a fábrica muda recomendação, validação e notificação sem mudar o orquestrador    | `tests/integration/fabricas-projeto.test.ts`               | idem, com PostgreSQL real                                               |
| Recomendador de animação que prioriza software de modelagem 3D                                         | `familias/animacao/recomendador-animacao.ts`               | `demonstracao-abstract-factory.test.ts`                                 |
| Relatório de animação com métricas de renderização                                                     | `familias/animacao/gerador-relatorio-animacao.ts`          | `demonstracao-abstract-factory.test.ts`                                 |
| Windows 10+ e Ubuntu 24.04.3+                                                                          | nada específico de sistema operacional; Docker e Node 22   | CI em `ubuntu-24.04` e `windows-latest`                                 |

### ATVIII

| Tarefa do enunciado                                                                            | Onde                                                                    | Teste                                             |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------- |
| Análise de anti-padrões, com refatorações                                                      | [docs/analise-antipadroes.md](docs/analise-antipadroes.md)              | —                                                 |
| Interfaces `AdaptadorArmazenamento`, `AdaptadorPagamento` e `AdaptadorProfissional`            | `application/ports/adaptador-*.ts`                                      | `adaptadores.test.ts`                             |
| Ao menos dois adaptadores por interface (implementados três, como no diagrama)                 | `infrastructure/adaptadores`                                            | `adaptadores.test.ts`                             |
| Sistemas externos simulados                                                                    | `infrastructure/externos`                                               | `adaptadores.test.ts`                             |
| `SistemaRecomendacao` recebe os adaptadores e não depende de implementações concretas          | `configurarAdaptadores` em `sistema-recomendacao.ts`                    | `adapter.test.ts`, `integracoes.test.ts`          |
| Interface `ServicoProjeto`, `ServicoAtomico` e `PacoteServico`                                 | `domain/entidades/servicos`                                             | `servicos.test.ts`, `composite.test.ts`           |
| `Projeto.servicoPrincipal` e `calcularCustoTotal` por delegação                                | `domain/entidades/projeto.ts`                                           | `servicos.test.ts`, `composite.test.ts`           |
| Validação recursiva de papéis e prazos                                                         | `ServicoAtomico.validar`, `PacoteServico.validar`, `ValidadorEstrutura` | `servicos.test.ts`, `validador-estrutura.test.ts` |
| `RecomendadorBase`, `CacheDecorator`, `AuditoriaDecorator` e `CompressaoDecorator`             | `application/strategies`                                                | `decoradores.test.ts`, `decorator.test.ts`        |
| Decoradores combinados em qualquer ordem, sem modificar `SistemaRecomendacao`                  | `montador-decoradores.ts`                                               | `decorator.test.ts`                               |
| Pilha definida em tempo de execução, por configuração ou preferência do produtor               | variável `DECORADORES` e campo `decoradores`                            | `decorator.test.ts`                               |
| Integração do Adapter: troca de provedor sem alterar a lógica de negócio                       | `tests/integration/adapter.test.ts`                                     | idem, com PostgreSQL real                         |
| Integração do Composite: custo e prazo em diferentes profundidades                             | `tests/integration/composite.test.ts`                                   | idem, com PostgreSQL real                         |
| Integração do Decorator: cache mais rápido, auditoria completa, dados menores, base inalterada | `tests/integration/decorator.test.ts`                                   | idem, com PostgreSQL real                         |
| Windows 10+, Ubuntu 24.04.3+ e derivadas                                                       | scripts sem bash, caminhos com `node:path`, Docker e Node 22            | CI em `ubuntu-24.04` e `windows-latest`           |

### ATVIV

| Tarefa do enunciado                                                                                                     | Onde                                                                                      | Verificação                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Containerização em vários containers numa rede interna                                                                  | `docker-compose.yml`, rede `cinebridge-net`                                               | `docker compose ps` com 9 `healthy` (14 desde a ATVV); `docker network inspect cinebridge-net` lista os 9 |
| `cinebridge-api`: o microsserviço das atividades anteriores, ponto de entrada REST                                      | `servicos/cinebridge-api`, porta 3000                                                     | 654 testes, `npm run demo`, `POST /projetos` 201, `/docs` 200                                             |
| `cinebridge-profissionais`: cadastro e consulta de profissionais, competências, avaliações e disponibilidades           | `servicos/cinebridge-profissionais`, porta 3001                                           | 139 testes; `GET :3001/profissionais?papel=DIRETOR`                                                       |
| `cinebridge-projetos`: ciclo de vida, métricas e resultados                                                             | `servicos/cinebridge-projetos`, porta 3002                                                | 174 testes; `GET :3002/projetos/{id}` com status e métricas                                               |
| `cinebridge-notificacoes`: e-mails, mensagens internas e alertas, acionado de forma assíncrona                          | `servicos/cinebridge-notificacoes`, porta 3003                                            | 122 testes; `GET :3003/notificacoes?projetoId={id}` com `EMAIL` e `INTERNA`                               |
| RabbitMQ no container `cinebridge-mq`                                                                                   | `docker-compose.yml`, `rabbitmq:3-management-alpine`                                      | `docker compose ps`; interface em `localhost:15672`                                                       |
| Consulta de profissionais publicada numa fila e respondida em outra                                                     | `cliente-rpc.ts` (api), `respondedor-consulta-profissionais.ts` (profissionais)           | `cliente-rpc.test.ts`, `respondedor-consulta-profissionais.test.ts`; logs dos dois serviços               |
| Projeto criado ou atualizado gera eventos consumidos pelas notificações                                                 | `registrador-ciclo-vida.ts` (projetos), `notificador-email.ts` e `notificador-interno.ts` | `registrador-ciclo-vida.test.ts`, `notificadores.test.ts`; `verificar-stack.mjs`                          |
| Um PostgreSQL por serviço, em containers separados                                                                      | `profissionais-db`, `projetos-db`, `recomendacoes-db`, `notificacoes-db`                  | tabelas conferidas em cada banco; `recomendacoes-db` sem `profissional`                                   |
| Bancos na rede interna, isolados da rede externa                                                                        | `DB_HOST=<serviço>-db` e `DB_PORT=5432` nos `.env.docker`; portas do host em `127.0.0.1`  | `docker compose ps`                                                                                       |
| Etapa 1: Docker Desktop no Windows ou Docker Engine e Compose no Linux; `docker --version` e `docker-compose --version` | [O que precisa estar instalado](#o-que-precisa-estar-instalado-na-máquina)                | —                                                                                                         |
| Etapa 2: um Dockerfile por serviço, com `node:18-alpine`, `/usr/src/app`, `npm install`, `EXPOSE` e `CMD`               | `servicos/*/Dockerfile`                                                                   | imagens de 278 a 340 MB; **desvio**: `node:22-alpine` (ver [Dockerfiles](#dockerfiles))                   |
| Etapa 2: variáveis de ambiente em arquivos `.env` por serviço, com banco e RabbitMQ                                     | `servicos/*/.env.docker` no `env_file`                                                    | `DB_*` e `RABBITMQ_*` nos quatro                                                                          |
| Etapa 3: `docker-compose.yml` na raiz com todos os serviços, `postgres:15-alpine` e `rabbitmq:3-management-alpine`      | `docker-compose.yml`                                                                      | 9 serviços                                                                                                |
| Etapa 3: portas, volumes dos bancos, senhas do PostgreSQL e credenciais do RabbitMQ                                     | `ports`, `volumes`, `POSTGRES_PASSWORD`, `RABBITMQ_DEFAULT_USER/PASS`                     | dados e filas sobrevivem a `down`/`up`                                                                    |
| Etapa 3: rede `cinebridge-net` do tipo `bridge`                                                                         | `networks.cinebridge-net`                                                                 | `docker network inspect cinebridge-net` → `bridge`, sem prefixo                                           |
| Etapa 4: comunicação via RabbitMQ em vez de HTTP entre os serviços                                                      | `infrastructure/mensageria` de cada serviço                                               | nenhuma chamada HTTP de um serviço para outro em `servicos/*/src`                                         |
| Etapa 4: fila `consulta-profissionais` e fila de retorno com identificador único                                        | `consulta-profissionais.resposta.<uuid>`, `replyTo` e `correlationId`                     | a fila de retorno aparece durante a consulta e some; `correlationId` nos logs                             |
| Etapa 4: biblioteca `amqplib` e host `cinebridge-mq`                                                                    | `package.json` dos 4; `RABBITMQ_HOST=cinebridge-mq` nos 4 `.env.docker`                   | `Conectado ao RabbitMQ em cinebridge-mq:5672` nos logs                                                    |
| Etapa 4: filas duráveis e com confirmação de entrega                                                                    | `durable: true`, `publicador-confirmado.ts` (`waitForConfirms`), `ack` manual             | `publicador-confirmado.test.ts`; mensagens esperam com o consumidor parado                                |
| Etapa 5: consumidor do profissionais lê o banco e responde na fila de retorno                                           | `RespondedorConsultaProfissionais`                                                        | 9.491 perfis do `profissionais-db` em 28,3 MiB                                                            |
| Etapa 5: projetos publica em `eventos-projetos` ao criar, atualizar ou finalizar                                        | `RegistradorCicloVida`: `PROJETO_CRIADO`, `PROJETO_ATUALIZADO`, `PROJETO_FINALIZADO`      | `ciclo-vida.test.ts`, `fluxo-ciclo-vida.test.ts`                                                          |
| Etapa 5: notificações consome `eventos-projetos` e dispara os alertas                                                   | `NotificadorEmail` e `NotificadorInterno`                                                 | 38 avisos (19 `EMAIL` + 19 `INTERNA`) por projeto na verificação                                          |
| Etapa 5: consumidor com `amqplib` e Observer                                                                            | `ConsumidorFila` (Sujeito) com observadores registrados                                   | `consumidor-fila.test.ts` nos três serviços novos                                                         |
| Etapa 6: `/health` com 200 quando o banco e o RabbitMQ estão disponíveis                                                | `saude.routes.ts` (api), `app.ts` dos novos                                               | 200 ↔ 503 ao parar e subir o RabbitMQ e cada banco                                                        |
| Etapa 6: `healthcheck` com `curl -f` nos serviços e `pg_isready` nos bancos                                             | `docker-compose.yml`                                                                      | `docker inspect` de cada container                                                                        |
| Etapa 7: `docker-compose up -d` e `docker-compose logs -f`                                                              | [Como executar](#como-executar) e [Conferir se subiu](#conferir-se-subiu)                 | 9 `healthy` em 28 s (na ATVIV); logs de conexão em todos                                                  |
| Etapa 7: requisição ao api processada, profissionais consultados, projeto registrado e notificações enviadas            | `scripts/verificar-stack.mjs`                                                             | **7 de 7** passos                                                                                         |
| Etapa 7: tráfego monitorado na interface do RabbitMQ com `guest/guest`                                                  | http://localhost:15672                                                                    | filas, consumidores e taxas visíveis                                                                      |
| Diagrama: portas 3000–3003, 5432–5435, 5672 e 15672; cada serviço persiste no seu banco                                 | `docker-compose.yml`, [diagrama](docs/diagrama-4.png)                                     | portas conferidas; notificações gravam os avisos                                                          |
| Windows 10+, Ubuntu 24.04.3+ e derivadas                                                                                | sem script bash no host, `.gitattributes`, Docker e Node 22                               | stack testada no Windows 11; CI em `ubuntu-24.04` e `windows-latest`                                      |

### ATVV

| Tarefa do enunciado                                                                              | Onde                                                                              | Verificação                                                                                |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Etapa 1: `/metrics` no formato Prometheus nos 4 serviços, com `prom-client`                      | `infrastructure/observabilidade/metricas.ts` e `metricas-http.ts` de cada serviço | `curl :300N/metrics`; passo 2 do `verificar-observabilidade.mjs`                           |
| Etapa 1: requisições, tempo por rota, erros, tamanho do payload e heap                           | catálogo em [Métricas](#métricas)                                                 | `metricas-http.test.ts`; painéis do Saúde Operacional                                      |
| Etapa 1: profissionais cadastrados e por especialidade                                           | profissionais, `cinebridge_profissionais_*`                                       | passo 4 do script (métrica de domínio com valor)                                           |
| Etapa 1: projetos ativos por gênero                                                              | projetos, `cinebridge_projetos_ativos`                                            | passo 4 do script (coerente com o tráfego do passo 3)                                      |
| Etapa 1: tempo médio de execução de cada algoritmo                                               | api, `cinebridge_recomendacao_duracao_segundos`                                   | painel "Tempo médio de execução por algoritmo"                                             |
| Etapa 1: taxa de entrega por canal                                                               | notificações, `cinebridge_notificacoes_entregas_total`                            | passo 4 do script (coerente com o tráfego do passo 3)                                      |
| Etapa 1: logs JSON no stdout com timestamp, nível, serviço, correlação, mensagem e metadados     | `infrastructure/observabilidade/logs.ts`                                          | `logs.test.ts`; `docker logs`; passo 5 do script (Loki)                                    |
| Etapa 1: trace id propagado no HTTP e no RabbitMQ, uma requisição seguida por todos os serviços  | `rastreamento.ts`, `rastreamento-http.ts`, `instrumentacao-mensageria.ts`         | trace de 11 spans e 4 serviços no Jaeger; passo 6 do script                                |
| Etapa 2: Prometheus coletando os microsserviços e o RabbitMQ (exporter)                          | `observabilidade/prometheus/prometheus.yml`, `rabbitmq_prometheus`                | `/api/v1/targets` com os 6 alvos `up`                                                      |
| Etapa 2: Grafana com dashboards pré-configurados                                                 | `observabilidade/grafana/`                                                        | volume novo do Grafana: 3 fontes e 3 dashboards sem ação manual                            |
| Etapa 2: Loki recebendo os logs pelo driver de logging do Docker                                 | plugin `grafana/loki-docker-driver`, `x-logging-loki` no `docker-compose.yml`     | passo 5 do script                                                                          |
| Etapa 2: Jaeger com os traces e a interface                                                      | `cinebridge-jaeger`, http://localhost:16686                                       | passo 6 do script                                                                          |
| Etapa 2: volumes persistentes e rede `cinebridge-net`                                            | `docker-compose.yml`                                                              | dados mantidos depois de `down` sem `-v` e `up`                                            |
| Etapa 3: "Saúde Operacional", "Inteligência de Negócio" e "Evolução Dinâmica"                    | `observabilidade/grafana/dashboards/*.json`                                       | passo 8 do script; [capturas](#dashboards)                                                 |
| Etapa 3: alertas visuais nos limiares do Saúde Operacional                                       | `thresholds` dos painéis                                                          | fila `atualizacoes-projetos` em 150, vermelha, com o projetos parado                       |
| Etapa 4: `cinebridge-governanca` consome o Prometheus, aplica regras e publica no RabbitMQ       | `servicos/cinebridge-governanca`                                                  | `verificar-governanca.mjs`: **7 de 7**                                                     |
| Etapa 4: ações 1 a 4 (estratégia com auditoria, cache, escala pela API do Docker, logs e traces) | `domain/regras/*`, `motor-governanca.ts`                                          | passos 2 a 6 do `verificar-governanca.mjs`                                                 |
| Procedimento: testes de cada serviço (`/metrics`, JSON, spans)                                   | `tests/unit/infrastructure/observabilidade` de cada serviço                       | **1.654 testes** (196, 232, 171, 754 e 301), cobertura de 98,47% a 99,35% das statements   |
| Procedimento: scripts de verificação                                                             | `scripts/verificar-observabilidade.mjs` e `verificar-governanca.mjs`              | **8 de 8** e **7 de 7**, código 0                                                          |
| Windows 10+, Ubuntu 24.04.3+ e derivadas                                                         | scripts em Node, socket do Docker montado, plugin nos dois                        | stack no Windows 11; CI em `ubuntu-24.04` e `windows-latest` ainda não executado no GitHub |

## Desempenho

Números das atividades anteriores (o monolito, sem RabbitMQ), não medidos de novo na ATVIV:

| Cenário (POST /projetos, 6 papéis, 10 mil profissionais) | Resultado                                    |
| -------------------------------------------------------- | -------------------------------------------- |
| Requisição isolada                                       | 0,27 s                                       |
| 100 requisições simultâneas                              | todas abaixo de 2 s (máximo 1,81 s), 0 erros |
| 100 conexões contínuas por 30 s                          | 87 req/s, p99 1,76 s, 0 erros                |
| 100 simultâneas, medido de novo após a ATVII             | p50 0,82–0,89 s, máximo 0,95 s, 0 erros      |
| 100 simultâneas na ATVIII, sem cache                     | p50 1,20–1,65 s, máximo 1,84 s, 0 erros      |
| 100 simultâneas na ATVIII, com cache                     | p50 0,62–0,77 s, máximo 0,91 s, 0 erros      |

Medido na ATVIV, com a stack completa no Docker (Windows 11):

| Cenário                                                             | Resultado                                               |
| ------------------------------------------------------------------- | ------------------------------------------------------- |
| `POST /projetos`, 2 processos no api, 1 a cada 5 s por 2,5 min (30) | mediana 38 ms, p90 70 ms, máximo 180 ms, 0 erros        |
| `POST /projetos`, 4 processos no api, 1 a cada 5 s por 3,3 min (40) | mediana 39 ms, p90 67 ms, máximo 190 ms, 0 erros        |
| `POST /projetos`, 10 seguidos, 2 processos                          | mediana 79 ms, p90 171 ms                               |
| RPC `listar-ativos` (9.491 perfis, 28,3 MiB)                        | 1,5 s sozinho; 3,1–3,8 s com 4 processos ao mesmo tempo |
| Seed de 10.000 profissionais                                        | 9,4 s                                                   |
| Subida com imagens prontas e volumes semeados                       | 9 `healthy` em 28 s                                     |
| Memória da stack, 2 processos no api                                | ~0,9 GB estável, ~1,3 GB no pico                        |
| Memória da stack, 4 processos no api                                | ~1,3 GB estável, ~2,0 GB no pico                        |

As séries de 30 e 40 requisições atravessaram vários vencimentos do cache de 60 s, e nenhuma
requisição esperou o RPC. Metodologia, as otimizações medidas e a precisão de cada estratégia estão
em [docs/desempenho.md](docs/desempenho.md).

Medido na ATVV, com a stack completa e a observabilidade ligada (Windows 11, Docker Desktop com
7,63 GiB, Docker Engine 29.5.3, Compose v5.1.4). O `POST /projetos` usou a mesma metodologia da
ATVIV (1 a cada 5 s por 2,5 min, 30 envios, 0 erros), para comparar o custo da instrumentação e da
stack de observabilidade rodando junto:

| Cenário                                              | Mediana | p90    | Máximo   |
| ---------------------------------------------------- | ------- | ------ | -------- |
| `POST /projetos`, 4 processos no api                 | 74 ms   | 120 ms | 246 ms   |
| `POST /projetos`, 2 processos no api                 | 64 ms   | 195 ms | 1.042 ms |
| ATVIV, 4 processos no api (40 envios, para comparar) | 39 ms   | 67 ms  | 190 ms   |

| Cenário                                                         | Resultado                                              |
| --------------------------------------------------------------- | ------------------------------------------------------ |
| Carga de 60 s, 4 concorrentes, 4 processos no api               | 1.473 requisições, mediana 129 ms, p90 257 ms, 0 erros |
| Carga de 60 s, 4 concorrentes, 2 processos no api               | 1.302 requisições, mediana 152 ms, p90 300 ms, 0 erros |
| `/metrics` do api (4 processos agregados), em repouso           | mediana 10 a 12 ms                                     |
| `/metrics` do api sob carga                                     | mediana 96 ms                                          |
| Cálculo da precisão (Precision@5), só no processo 1 do api      | 2,5 a 2,9 s                                            |
| Subida com imagens prontas, até todos saudáveis (14 containers) | 33 a 52 s                                              |
| Memória da stack, 4 processos, estável / pico sob carga         | 1.883 a 2.083 MiB / 3.156 MiB                          |
| Memória da stack, 2 processos, estável / pico sob carga         | 1.504 MiB / 2.297 MiB                                  |

Nas ações do demo da governança, contadas a partir da subida dela: rotação de logs e redução da
amostragem no primeiro ciclo; `aumentar-ttl-cache` aos 41 s; `alternar-estrategia` aos 91 s;
`criar-replica` aos 101 s; `reduzir-ttl-cache` aos 171 s; `remover-replicas` cerca de 3 a 5 min
depois da criação. A mediana do `POST /projetos` com 4 processos passou de 39 ms (ATVIV) para
74 ms: a diferença reúne a instrumentação e a stack de observabilidade na mesma máquina, que não
foram separadas nesta medição.

## Documentos

| Arquivo                                                    | Conteúdo                                                  |
| ---------------------------------------------------------- | --------------------------------------------------------- |
| [docs/analise-critica.md](docs/analise-critica.md)         | rigidez, fragilidade e imobilidade da ATVI e as correções |
| [docs/analise-antipadroes.md](docs/analise-antipadroes.md) | anti-padrões examinados na ATVIII e as refatorações       |
| [docs/desempenho.md](docs/desempenho.md)                   | medições de desempenho, resiliência e precisão            |
| [docs/atv4.pdf](docs/atv4.pdf)                             | enunciado da ATVIV                                        |
| [docs/atv5.pdf](docs/atv5.pdf)                             | enunciado da ATVV                                         |
| [docs/diagrama-4.png](docs/diagrama-4.png)                 | diagrama de implantação da ATVIV                          |

---

<details>
<summary>🎬 Cena pós-créditos</summary>

```text
 ________________________________
|\  /\  /\  /\  /\  /\  /\  /\  /|
| \/  \/  \/  \/  \/  \/  \/  \/ |
|________________________________|
| CINEBRIDGE                     |
| CENA ............ pós-créditos |
| TOMADA .................. ATVV |
| DIREÇÃO .... Equipe CineBridge |
|________________________________|
```

- **Elenco:** 10.000 profissionais gerados pelo seed, agora com camarim próprio no `profissionais-db`. Viajam até o api em 28,3 MiB de mensagem.
- **Roteiro:** 14 containers, 3 filas de trabalho, 3 dashboards e nenhuma chamada HTTP entre os quatro serviços.
- **Efeitos especiais:** uma fila de retorno que aparece a cada consulta e some antes de a interface do RabbitMQ piscar, e uma réplica que nasce quando a CPU passa do limite e some quando ela baixa, sem ninguém apertar um botão.
- **Aviso:** nenhum profissional foi maltratado durante os 1.654 testes. Algumas mensagens foram entregues duas vezes, mas ninguém recebeu o mesmo e-mail duas vezes.
- **Agradecimentos especiais:** Prof. Dr. Eng. Gerson Penha.

Psiu: a Cena 1 passa toda vez que o api sobe, uma tomada por processo. Procure por "tomada" em
`docker compose logs cinebridge-api`.

</details>

<details>
<summary>📨 Uma mensagem fora do contrato</summary>

Esta mensagem não passa por nenhuma fila. O `ehEventoProjeto` do `cinebridge-notificacoes` a
descartaria com `nack(false, false)` por tipo desconhecido, então ela foi entregue aqui, em mãos.

```json
{
  "id": "atv5-entrega-final",
  "versao": 1,
  "tipo": "ATIVIDADE_ENTREGUE",
  "ocorridoEm": "2026-12-07T21:30:00.000Z",
  "origem": "cinebridge-aluno",
  "correlacaoId": "atvi-atvii-atviii-atviv-atvv",
  "dados": {
    "destinatario": "Prof. Dr. Eng. Gerson Penha",
    "assunto": "Cinco atividades, um CineBridge",
    "corpo": "O monólito da ATVI virou quatro serviços que só conversam por mensagem e, agora, se observam e se ajustam sozinhos. Obrigado por cada enunciado.",
    "anexos": ["docs/prints/dashboard-evolucao-dinamica.png"],
    "respostaEsperada": "ack"
  }
}
```

- **Garantia de entrega:** pelo menos uma vez. Se ela chegar duas vezes, conte só uma: o `id` é o
  mesmo.
- **Prazo (`expiration`):** nenhum. É uma mensagem durável e sobrevive a reinícios do broker e a
  revisões de nota.
- **Confirmação:** basta um `ack`. Um `nack` também é aceito, mas a mensagem volta para a fila em
  5 s (`RABBITMQ_ATRASO_NOVA_TENTATIVA_MS`).
- **Rastreio:** se passasse por uma fila, ela levaria o `traceparent` nos `headers` AMQP e
  apareceria como mais um span `processar` no Jaeger. Entregue em mãos, não deixa trace nem linha na
  auditoria da governança.

</details>

<details>
<summary>🎞️ Erros de gravação</summary>

Tudo aqui aconteceu de verdade durante as filmagens das ATVIV e ATVV. Nenhum teste foi dublado.

- **Tomada 1:** o `profissionais-db` chegou ao set e encontrou o camarim 5432 ocupado por um PostgreSQL do próprio Windows. Gravou na 55432, com `PROFISSIONAIS_DB_PORTA`, sem mudar uma linha do roteiro.
- **Tomada 2:** o teste do Composite pediu para desfazer "a última migração", e a última já não era a dele. Desfez a separação do cadastro de profissionais e levou junto outros 4 arquivos de integração. Agora ele desfaz e refaz só a própria migração.
- **Tomada 3:** o teste de integração esperava os avisos genéricos da ATVI em `/mensagens/produtor-1`, mas eles tinham se mudado para o `cinebridge-notificacoes`. O figurino foi trocado pelos avisos do notificador da ficção.
- **Tomada 4:** depois dos builds, a memória livre do Windows caiu para 1,69 GB, mas os containers somavam ~0,5 GB. O culpado era o cache de páginas da VM do WSL, dispensado com um `drop_caches` sem parar nenhum container.
- **Tomada 5:** o disco do Docker Desktop (`docker_data.vhdx`) chegou a 45 GB e encheu o `C:` da máquina de filmagem. A equipe de cenografia passou a rodar `docker builder prune -f` depois de cada build, e o arquivo VHDX, que não encolhe sozinho, ficou como lembrete.
- **Tomada 6:** o Badger do Jaeger reservou 2 GiB esparsos, e o volume parecia parado em ~2,28 GB enquanto os traces cresciam. A regra de volumes nunca disparava; hoje ela mede os blocos ocupados em disco, com o volume montado só para leitura.
- **Tomada 7:** a rotação de logs da governança apagou também os logs de auditoria da própria governança (no demo sobraram 2 de 21 linhas). O seletor agora a exclui da faxina.
- **Tomada 8:** com o limite de CPU do demo em 2%, as réplicas do api nunca saíam de cena: o api parado já gasta de 2,0% a 4,2% por container. Os limites foram para 10% e 5%.

</details>
