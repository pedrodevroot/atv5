# Planejamento da ATVIV — CineBridge containerizada

| Item            | Valor                                                                                         |
| --------------- | --------------------------------------------------------------------------------------------- |
| Disciplina      | Técnicas de Programação — Prof. Dr. Eng. Gerson Penha (FATEC)                                 |
| Atividade       | ATVIV (o PDF usa esse nome) — containerização e mensageria                                    |
| Fontes          | `docs/atv4.pdf` (enunciado, 5 páginas), `docs/diagrama-4.png` (diagrama de implantação)       |
| Base de código  | commit `dcbfbe2` ("chore: base para atv4"), que é o código entregue na ATVIII                 |
| Repositório     | `https://github.com/pedrodevroot/atv4.git` (o README ainda aponta para `atv3`)                |
| Status do plano | **Aguardando o aluno responder as decisões bloqueantes D1 a D5 (seção 5)** antes da execução |

---

## 0. Como usar este plano (leia antes de qualquer tarefa)

Este documento é autossuficiente: quem executa uma tarefa não precisa ter lido o PDF. Regras que
valem para **todas** as tarefas:

1. **Git é somente leitura.** Pode usar `git status`, `log`, `diff`, `show`, `branch`. Nunca
   `add`, `commit`, `checkout`, `switch`, `branch <nova>`, `merge`, `stash`, `reset`, `push`. Quem
   commita é o aluno. Mover arquivos é feito com o sistema de arquivos (`mv`/`Move-Item`), não com
   `git mv`.
2. **Uma árvore de trabalho só.** Não há branches por tarefa, então duas tarefas só rodam em
   paralelo se os arquivos que elas tocam forem **disjuntos** (a seção 8 já leva isso em conta).
3. **Decisões marcadas `[Dn]`** dependem da resposta do aluno na seção 5. Se a decisão não tiver
   sido respondida, use a opção marcada como **recomendada** e registre isso no relatório da tarefa.
4. **Regras de código herdadas do projeto** (o lint quebra se não forem seguidas):
   - **Proibido escrever comentários** em código TypeScript/JavaScript: a regra
     `cinebridge/sem-comentarios` do `eslint.config.js` reprova qualquer comentário. Documentação vai
     para README/docs.
   - ESM (`"type": "module"`): imports relativos **com extensão `.js`** (`'./config.js'`).
   - `verbatimModuleSyntax` + `consistent-type-imports`: tipos importados com `import type`.
   - `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals/Parameters`, sem `any`.
   - Prettier: aspas simples, vírgula final, 100 colunas, LF.
   - Nomes de domínio, mensagens e logs em **português**; camadas com nomes em inglês
     (`application/`, `infrastructure/`, `domain/`, `api/`), como no código atual.
5. **Nada de números inventados.** Contagem de testes, cobertura, tempos e quantidades no README
   só entram depois de medidos (tarefa T16).
6. **Ao terminar uma tarefa**, rode as verificações listadas nela e relate o que passou, o que não
   passou e o que não pôde ser executado (por falta de permissão ou de Docker).

---

## 1. Resumo da atividade e objetivo da entrega

A ATVIV pede a **containerização completa** da plataforma CineBridge em **quatro microsserviços
Node.js/TypeScript**, cada um com o **próprio PostgreSQL**, conversando **só por RabbitMQ**
(biblioteca `amqplib`), todos orquestrados por um `docker-compose.yml` na raiz, numa rede Docker
chamada `cinebridge-net`, com **health checks** em todos os serviços e bancos.

| Container                 | Papel no enunciado                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| `cinebridge-api`          | o microsserviço de recomendação e orquestração das ATVI–ATVIII; ponto de entrada REST               |
| `cinebridge-profissionais`| cadastro e consulta de profissionais; responde às consultas do recomendador pela fila              |
| `cinebridge-projetos`     | ciclo de vida dos projetos, métricas e resultados; publica eventos na fila `eventos-projetos`       |
| `cinebridge-notificacoes` | e-mails, mensagens internas e alertas; consome `eventos-projetos`                                   |
| `cinebridge-mq`           | RabbitMQ (`rabbitmq:3-management-alpine`), barramento de mensagens, UI em `localhost:15672`         |
| 4 bancos                  | `profissionais-db`, `projetos-db`, `recomendacoes-db`, `notificacoes-db` (`postgres:15-alpine`)    |

**Objetivo da entrega:** com Docker instalado (Windows 10+ ou Ubuntu 24.04.3+), `docker compose up -d`
(ou `docker-compose up -d`) sobe os 9 containers saudáveis; um `POST` no endpoint de recomendação do
`cinebridge-api` gera a recomendação, consulta profissionais **via RabbitMQ**, registra o projeto no
`cinebridge-projetos` e faz o `cinebridge-notificacoes` enviar avisos, tudo visível nos logs e na
interface do RabbitMQ (`guest/guest`). O README é atualizado para a ATVIV sem perder o padrão atual.

Hoje o repositório tem **um** serviço (o recomendador, monolítico, com profissionais, projetos e
notificações dentro dele), **um** PostgreSQL 18 e nenhum RabbitMQ.

---

## 2. Requisitos (R1..R41 do PDF e do diagrama, RA1 do aluno)

Classificação: **[PDF]** obrigatório pelo texto; **[DIAG]** vem do diagrama; **[IMPL]** implícito;
**[ALUNO]** pedido do aluno. A coluna "Aceite" é o critério verificável.

### 2.1 Visão geral da arquitetura (página 2 e 3 do PDF)

| ID  | Trecho do PDF                                                                                                                                                                                                                                                                                                 | Aceite                                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | "A quarta atividade consiste na containerização completa do sistema, dividindo-o em múltiplos containers que se comunicarão entre si por meio de uma rede interna"                                                                                                                                          | `docker compose ps` lista 9 containers na rede `cinebridge-net`, todos `healthy`                                                               |
| R2  | "O primeiro container, denominado "cinebridge-api", hospeda o microsserviço de recomendação e orquestração que desenvolvemos nas atividades anteriores, expondo seus endpoints REST para o mundo exterior e atuando como o ponto de entrada principal da aplicação."                                        | container `cinebridge-api` na porta 3000; endpoints das ATVI–ATVIII respondem como antes; testes do api passam                                 |
| R3  | "O segundo container, chamado "cinebridge-profissionais", gerencia todo o cadastro e a consulta de profissionais, incluindo suas competências, avaliações e disponibilidades, sendo este o serviço que o recomendador consulta para obter a lista de candidatos para cada projeto."                         | container `cinebridge-profissionais` (3001) dono das tabelas de profissional, competência, avaliação, participação e disponibilidade          |
| R4  | "O terceiro container, "cinebridge-projetos", é responsável pelo ciclo de vida completo dos projetos, desde a sua criação e configuração até o armazenamento de suas métricas e resultados, servindo como a fonte de verdade para todas as informações relacionadas aos projetos audiovisuais."            | container `cinebridge-projetos` (3002) guarda cada projeto com status e métricas; `GET /projetos/{id}` devolve o registro                     |
| R5  | "O quarto container, "cinebridge-notificacoes", atua como um serviço especializado em enviar e-mails, mensagens internas e outros tipos de alertas para produtores e profissionais, sendo acionado assincronamente sempre que eventos relevantes ocorrem, como a geração de uma recomendação ou a aceitação de um convite." | container `cinebridge-notificacoes` (3003); recomendação gerada e convite aceito geram avisos (e-mail simulado + mensagem interna) gravados |
| R6  | "O RabbitMQ será executado em seu próprio container, denominado "cinebridge-mq", e atuará como o barramento de eventos entre os microsserviços."                                                                                                                                                            | serviço e container `cinebridge-mq` no compose                                                                                                 |
| R7  | "Sempre que o serviço de recomendação precisar consultar profissionais, ele publicará uma mensagem em uma fila específica, que será consumida pelo serviço de profissionais, o qual retornará a resposta em outra fila."                                                                                    | log do api mostra a publicação em `consulta-profissionais`; log do profissionais mostra a consulta; a resposta chega na fila de retorno       |
| R8  | "quando um projeto for criado ou atualizado, o serviço de projetos publicará eventos que serão consumidos pelo serviço de notificações para disparar alertas apropriados."                                                                                                                                  | fila `eventos-projetos` com publicações do projetos e consumo do notificações                                                                 |
| R9  | "cada microsserviço terá seu próprio banco de dados PostgreSQL, executado em containers separados [...] O serviço de profissionais terá seu banco "profissionais-db", o serviço de projetos terá "projetos-db", e assim por diante."                                                                       | 4 containers de banco; nenhum serviço conecta no banco de outro (conferir os `.env.docker`)                                                    |
| R10 | "A comunicação entre os microsserviços e seus respectivos bancos de dados será feita através de uma rede interna do Docker, que isolaremos da rede externa para garantir segurança."                                                                                                                        | serviços usam `DB_HOST=<nome>-db` e porta 5432 na rede; portas dos bancos no host presas em `127.0.0.1` [D7]                                  |

### 2.2 Etapas 1 a 3 (página 4)

| ID  | Trecho do PDF                                                                                                                                                                                                                              | Aceite                                                                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| R11 | "instalar o Docker Desktop em suas máquinas Windows ou o Docker Engine e o Docker Compose em sistemas Linux [...] Verificar a instalação com os comandos "docker --version" e "docker-compose --version" no terminal."                     | README traz instalação (Windows e Ubuntu) e os dois comandos de verificação                                                       |
| R12 | "A segunda etapa consiste na criação dos Dockerfiles para cada um dos quatro microsserviços."                                                                                                                                              | existem 4 `Dockerfile`, um por serviço                                                                                            |
| R13 | "Cada Dockerfile deve começar com a imagem base "node:18-alpine""                                                                                                                                                                          | primeira linha `FROM node:18-alpine` **ou** desvio justificado no README **[D1]**                                                 |
| R14 | "deve definir o diretório de trabalho como "/usr/src/app", copiar os arquivos "package.json" e "package-lock.json" para este diretório, executar "npm install" [...], copiar o restante do código fonte e, finalmente, definir o comando de inicialização, como "npm start" ou "node dist/main.js"." | cada Dockerfile tem `WORKDIR /usr/src/app`, `COPY package.json package-lock.json ./`, `RUN npm install`, `COPY . .`, `CMD ["node", "dist/main.js"]` |
| R15 | "configurem as variáveis de ambiente dentro do Dockerfile ou, preferencialmente, utilizem arquivos ".env" para cada serviço, contendo as configurações de conexão com o banco de dados e com o RabbitMQ."                                   | cada serviço tem seu arquivo de ambiente (`.env.docker` **[D8]**) com `DB_*` e `RABBITMQ_*`, usado via `env_file`                 |
| R16 | "Cada serviço deve expor sua porta específica através do comando "EXPOSE" no Dockerfile."                                                                                                                                                  | `EXPOSE 3000`, `3001`, `3002`, `3003`                                                                                             |
| R17 | "criação do arquivo "docker-compose.yml" na raiz do projeto, que orquestrará todos os containers. Este arquivo deve definir todos os serviços, incluindo os bancos de dados e o RabbitMQ, com suas respectivas imagens oficiais disponíveis no Docker Hub." | `docker-compose.yml` na raiz com os 9 serviços                                                                                    |
| R18 | "Para o PostgreSQL, utilizar a imagem "postgres:15-alpine""                                                                                                                                                                                | os 4 bancos com `image: postgres:15-alpine`                                                                                       |
| R19 | "para o RabbitMQ, utilizar a imagem "rabbitmq:3-management-alpine", que já inclui a interface de gerenciamento web."                                                                                                                      | `image: rabbitmq:3-management-alpine`                                                                                             |
| R20 | "Cada serviço deve ter definidas suas portas mapeadas para o host, volumes para persistência de dados (para os bancos de dados) e variáveis de ambiente, como senhas do PostgreSQL e credenciais do RabbitMQ."                             | todos com `ports`; bancos com volume nomeado; `POSTGRES_PASSWORD` e `RABBITMQ_DEFAULT_USER/PASS` no compose                       |
| R21 | "A rede "cinebridge-net" deve ser criada como uma rede interna do tipo "bridge", que permitirá a comunicação entre os containers por seus nomes de serviço."                                                                               | `networks: cinebridge-net: { name: cinebridge-net, driver: bridge }`; `docker network ls` mostra `cinebridge-net` sem prefixo     |

### 2.3 Etapas 4 e 5 (páginas 4 e 5)

| ID  | Trecho do PDF                                                                                                                                                                                                                                                                                    | Aceite                                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| R22 | "modificação do código de cada microsserviço para se comunicar via RabbitMQ em vez de fazer chamadas HTTP diretas entre si."                                                                                                                                                                    | nenhum serviço faz `fetch`/HTTP para outro serviço (grep por `localhost:300`/`cinebridge-` em `src/` só acha configs MQ) |
| R23 | "publicar uma mensagem em uma fila chamada "consulta-profissionais" e aguardar a resposta em uma fila de retorno, que pode ser nomeada dinamicamente com um identificador único para cada requisição."                                                                                          | fila `consulta-profissionais`; cada requisição cria `consulta-profissionais.resposta.<uuid>` com `replyTo` e `correlationId` [D11] |
| R24 | "Os empreendedores deverão utilizar a biblioteca "amqplib" para Node.js"                                                                                                                                                                                                                        | `amqplib` nas dependências dos 4 serviços                                                                                |
| R25 | "A configuração da conexão com o RabbitMQ deve utilizar o nome do container "cinebridge-mq" como host"                                                                                                                                                                                          | `RABBITMQ_HOST=cinebridge-mq` nos 4 arquivos de ambiente do Docker                                                       |
| R26 | "As filas devem ser declaradas como duráveis e com confirmação de entrega para garantir resiliência."                                                                                                                                                                                          | `assertQueue(..., { durable: true })`; publicação em `ConfirmChannel` com `waitForConfirms`; consumo com `noAck: false` e `ack` explícito; UI mostra "D" nas filas |
| R27 | "O serviço de profissionais deve ter um consumidor que escuta a fila "consulta-profissionais", processa a requisição, consulta seu banco de dados PostgreSQL e publica a resposta na fila de retorno especificada na mensagem original."                                                          | resposta publicada em `msg.properties.replyTo` com o mesmo `correlationId`, dados vindos do `profissionais-db`            |
| R28 | "O serviço de projetos deve publicar eventos na fila "eventos-projetos" sempre que um projeto for criado, atualizado ou finalizado"                                                                                                                                                               | eventos `PROJETO_CRIADO`, `PROJETO_ATUALIZADO`, `PROJETO_FINALIZADO` publicados em `eventos-projetos`                     |
| R29 | "e o serviço de notificações deve consumir esta fila para disparar os alertas apropriados."                                                                                                                                                                                                      | notificações consome `eventos-projetos`, grava e "envia" (log) os avisos                                                  |
| R30 | "Cada consumidor deve ser implementado como um processo separado ou como uma thread dentro da aplicação, utilizando a biblioteca "amqplib" em conjunto com padrões de projeto como o Observer para tratar os eventos recebidos."                                                                 | cada consumidor é um `Sujeito` com `Observador`es registrados (classe e teste) [D10]                                     |

### 2.4 Etapas 6 e 7 e fechamento (página 5)

| ID  | Trecho do PDF                                                                                                                                                                                                                                                                                            | Aceite                                                                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| R31 | "Cada serviço deve expor um endpoint "/health" que retorna um status 200 quando o serviço está operacional e capaz de atender requisições, incluindo a conexão com seu banco de dados e com o RabbitMQ."                                                                                                | `GET /health` → 200 com banco e RabbitMQ disponíveis; **503** se qualquer um cair (hoje o api devolve 200 "degradado")        |
| R32 | "O arquivo docker-compose.yml deve definir a diretiva "healthcheck" para cada serviço, com o comando apropriado para verificar este endpoint, como "curl -f http://localhost:3000/health""                                                                                                              | cada serviço Node tem `healthcheck: test: ["CMD", "curl", "-f", "http://localhost:<porta>/health"]` e a imagem tem `curl`     |
| R33 | "Os bancos de dados também devem ter health checks baseados no comando "pg_isready" do PostgreSQL."                                                                                                                                                                                                    | os 4 bancos com `pg_isready` no `healthcheck`                                                                                  |
| R34 | "executar o comando "docker-compose up -d" para iniciar todos os containers em segundo plano."                                                                                                                                                                                                         | o comando sobe tudo sem passo manual (sem copiar `.env`)                                                                       |
| R35 | "verificar os logs de cada container com "docker-compose logs -f" para garantir que todos os serviços se iniciaram corretamente e estabeleceram as conexões mútuas."                                                                                                                                   | cada serviço loga "Conectado ao PostgreSQL", "Conectado ao RabbitMQ em cinebridge-mq:5672", "Consumindo a fila X", "ouvindo na porta N" |
| R36 | "enviando uma requisição HTTP para o endpoint de recomendação do serviço "cinebridge-api" e verificando se a recomendação é processada, se os profissionais são consultados via RabbitMQ, se o projeto é registrado no serviço de projetos e se as notificações são enviadas."                          | script `scripts/verificar-stack.mjs` (T13) passa nas quatro verificações                                                       |
| R37 | "Todo o tráfego de mensagens deve ser monitorado através da interface de gerenciamento do RabbitMQ, disponível em "http://localhost:15672" com as credenciais padrão "guest/guest""                                                                                                                    | login `guest/guest` funciona; filas visíveis com taxas                                                                          |
| R38 | "ele de ser compatível com as plataformas Windows 10 ou superior, Linux Ubuntu 24.04.03 ou superior e distribuições Linux derivadas do Ubuntu."                                                                                                                                                       | sem script bash no host; CI em `ubuntu-24.04` e `windows-latest`; README com instruções para os dois                           |

### 2.5 Do diagrama, implícitos e do aluno

| ID  | Origem                                                                                                                                                                                                                           | Aceite                                                                                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| R39 | [DIAG] portas: api 3000, profissionais 3001, projetos 3002, notificações 3003, `profissionais-db` 5432, `projetos-db` 5433, `recomendacoes-db` 5434, `notificacoes-db` 5435, RabbitMQ 5672 e 15672                              | `ports` do compose usam essas portas no host                                                              |
| R40 | [DIAG] "Persiste recomendações" (api → `recomendacoes-db`), "Persiste projetos", "Persiste profissionais", "Persiste notificações"                                                                                              | cada serviço grava no seu banco; notificações **persiste** os avisos (o PDF não diz, o diagrama diz)      |
| R41 | [DIAG] api "Publica mensagens" e "Consome respostas"; api ⇢ profissionais e api ⇢ projetos "Consulta indireta via MQ"; profissionais "Consome consultas" e "Publica respostas"; projetos "Publica eventos" e ⇢ notificações "Dispara notificações via MQ"; notificações "Consome eventos" | a mensageria implementada tem exatamente esses caminhos (seção 3.4)                                      |
| RI1 | [IMPL] "microsserviços desenvolvidos em Node.js e TypeScript" (página 2)                                                                                                                                                       | os 3 serviços novos em TypeScript estrito, como o api                                                     |
| RI2 | [IMPL] o api continua sendo "o microsserviço [...] que desenvolvemos nas atividades anteriores"                                                                                                                                 | os 10 padrões, `npm run demo`, rotas e testes das ATVI–ATVIII continuam funcionando                       |
| RA1 | [ALUNO] README atualizado para a ATVIV mantendo seções, ordem, estilo (títulos, tabelas, blocos, tom)                                                                                                                           | tarefa T15 (seção 7)                                                                                      |

> Atenção ao copiar do PDF: a quebra de linha come o hífen em "cinebridge-notificacoes" e em
> "consulta-profissionais" (o texto extraído vira "cinebridgenotificacoes" e "consultaprofissionais").
> Os nomes corretos têm hífen.

---

## 3. Arquitetura-alvo

### 3.1 Visão geral

```
                    HTTP :3000
 cliente ─────────────────────────► cinebridge-api ───────────► recomendacoes-db (5434→5432)
                                     │   ▲      │  "Persiste recomendações"
             consulta-profissionais  │   │      │ atualizacoes-projetos
             (RPC, replyTo dinâmico) │   │      ▼
                                     ▼   │   cinebridge-mq (5672, UI 15672)
                          cinebridge-profissionais ── profissionais-db (5432→5432)
                                                     │
                          cinebridge-projetos ◄──────┘ consome atualizacoes-projetos
                                │  publica eventos-projetos      ── projetos-db (5433→5432)
                                ▼
                          cinebridge-notificacoes                ── notificacoes-db (5435→5432)
```

Princípios:

- **Ninguém chama HTTP de outro serviço.** Toda conversa entre serviços passa pelo `cinebridge-mq`,
  usando a exchange padrão (`""`) com a routing key igual ao nome da fila (`sendToQueue`).
- **Cada serviço só conhece o próprio banco.** Dentro da rede, todo banco escuta na porta 5432;
  as portas 5432–5435 do diagrama são **as do host**.
- **Entrega pelo menos uma vez**: filas duráveis, mensagens persistentes, publisher confirms e `ack`
  manual depois de gravar. Os consumidores são **idempotentes** (seção 3.6 e 3.7).
- **Observer em todo consumidor**: o consumidor da fila é o `Sujeito`; quem trata a mensagem é um
  `Observador` registrado nele, como o barramento em memória da ATVI.

### 3.2 Containers

| Serviço (= container)       | Imagem                         | Porta host:container          | Banco (host da rede)  | Publica                                  | Consome                                     |
| --------------------------- | ------------------------------ | ----------------------------- | --------------------- | ---------------------------------------- | ------------------------------------------- |
| `cinebridge-api`            | build `servicos/cinebridge-api`| `3000:3000`                   | `recomendacoes-db`    | `consulta-profissionais`, `atualizacoes-projetos` | `consulta-profissionais.resposta.<uuid>` |
| `cinebridge-profissionais`  | build `servicos/cinebridge-profissionais` | `3001:3001`        | `profissionais-db`    | resposta no `replyTo`                    | `consulta-profissionais`                    |
| `cinebridge-projetos`       | build `servicos/cinebridge-projetos` | `3002:3002`             | `projetos-db`         | `eventos-projetos`                       | `atualizacoes-projetos`                     |
| `cinebridge-notificacoes`   | build `servicos/cinebridge-notificacoes` | `3003:3003`         | `notificacoes-db`     | —                                        | `eventos-projetos`                          |
| `cinebridge-mq`             | `rabbitmq:3-management-alpine` | `5672:5672`, `15672:15672`    | —                     | —                                        | —                                           |
| `profissionais-db`          | `postgres:15-alpine`           | `127.0.0.1:5432:5432` [D7]    | —                     | —                                        | —                                           |
| `projetos-db`               | `postgres:15-alpine`           | `127.0.0.1:5433:5432`         | —                     | —                                        | —                                           |
| `recomendacoes-db`          | `postgres:15-alpine`           | `127.0.0.1:5434:5432`         | —                     | —                                        | —                                           |
| `notificacoes-db`           | `postgres:15-alpine`           | `127.0.0.1:5435:5432`         | —                     | —                                        | —                                           |

### 3.3 Bancos de dados

| Banco (container)  | Base / usuário da aplicação               | Tabelas                                                                                                                                                                                  |
| ------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recomendacoes-db` | `cinebridge_recomendacao` / `recomendacao`| as atuais do api **menos** as de profissional: `projeto`, `requisito_papel`, `equipe`, `membro_equipe` (+ coluna `profissional jsonb`), `recomendacao`, `convite`, `auditoria`, `mensagem_interna`, `objeto_externo`, `transacao_externa`, `pagamento_membro` |
| `profissionais-db` | `cinebridge_profissionais` / `profissionais` | `profissional`, `competencia`, `avaliacao`, `participacao_projeto`, `disponibilidade` (DDL copiada das linhas 4–64 de `src/infrastructure/database/migrations/1790540000000-criar-esquema-inicial.ts`), `migracoes` |
| `projetos-db`      | `cinebridge_projetos` / `projetos`        | `projeto` (registro, status e métricas), `evento_projeto` (idempotência e reenvio), `migracoes`                                                                                         |
| `notificacoes-db`  | `cinebridge_notificacoes` / `notificacoes`| `notificacao`, `migracoes`                                                                                                                                                              |

O usuário da aplicação (sem superusuário) é criado por um script de init genérico
(`docker/postgres/init/10-criar-banco-servico.sh`), generalização do atual `10-recomendacao.sh`.

DDL do `projetos-db`:

```sql
CREATE TABLE projeto (
  id varchar(64) PRIMARY KEY,
  titulo varchar(200) NOT NULL,
  produtor_id varchar(64) NOT NULL,
  tipo_captacao varchar(20) NOT NULL,
  genero varchar(80) NOT NULL,
  duracao_minutos integer NOT NULL,
  orcamento numeric(14,2) NOT NULL,
  data_inicio timestamptz NOT NULL,
  data_entrega timestamptz NOT NULL,
  cidade varchar(120) NOT NULL,
  uf char(2) NOT NULL,
  estrategia varchar(64) NOT NULL,
  requisitos jsonb NOT NULL DEFAULT '[]'::jsonb,
  status varchar(20) NOT NULL CHECK (status IN ('CRIADO', 'EM_ANDAMENTO', 'FINALIZADO')),
  metricas jsonb NOT NULL DEFAULT '{}'::jsonb,
  criado_em timestamptz NOT NULL,
  atualizado_em timestamptz NOT NULL,
  finalizado_em timestamptz
);
CREATE INDEX ix_projeto_produtor ON projeto (produtor_id);

CREATE TABLE evento_projeto (
  evento_id varchar(64) PRIMARY KEY,
  projeto_id varchar(64) NOT NULL REFERENCES projeto (id) ON DELETE CASCADE,
  tipo varchar(40) NOT NULL,
  ocorrido_em timestamptz NOT NULL,
  recebido_em timestamptz NOT NULL DEFAULT now(),
  correlacao_id varchar(64),
  dados jsonb NOT NULL,
  evento_saida jsonb NOT NULL,
  publicado boolean NOT NULL DEFAULT false
);
CREATE INDEX ix_evento_projeto_projeto ON evento_projeto (projeto_id, ocorrido_em);
CREATE INDEX ix_evento_projeto_pendente ON evento_projeto (recebido_em) WHERE NOT publicado;
```

DDL do `notificacoes-db`:

```sql
CREATE TABLE notificacao (
  id bigserial PRIMARY KEY,
  evento_id varchar(64) NOT NULL,
  tipo_evento varchar(40) NOT NULL,
  motivo varchar(40) NOT NULL,
  projeto_id varchar(64) NOT NULL,
  destinatario_id varchar(64) NOT NULL,
  tipo_destinatario varchar(20) NOT NULL,
  canal varchar(10) NOT NULL CHECK (canal IN ('EMAIL', 'INTERNA')),
  assunto varchar(200) NOT NULL,
  corpo text NOT NULL,
  correlacao_id varchar(64),
  criada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ux_notificacao_entrega UNIQUE (evento_id, destinatario_id, canal, assunto)
);
CREATE INDEX ix_notificacao_destinatario ON notificacao (destinatario_id, criada_em DESC);
CREATE INDEX ix_notificacao_projeto ON notificacao (projeto_id, criada_em DESC);
```

Tabela de controle de migrações nos 3 serviços novos (eles usam `pg` direto, sem TypeORM):

```sql
CREATE TABLE IF NOT EXISTS migracoes (id varchar(100) PRIMARY KEY, aplicada_em timestamptz NOT NULL DEFAULT now());
```

### 3.4 Filas

Todas declaradas com **exatamente as mesmas opções** por quem publica e por quem consome (opções
diferentes derrubam o canal com `PRECONDITION_FAILED`). Exchange padrão, routing key = nome da fila.

| Fila                                       | Opções de declaração                         | Produtor                      | Consumidor (prefetch)              | Propriedades AMQP da mensagem                                                                                                           |
| ------------------------------------------ | -------------------------------------------- | ----------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `consulta-profissionais`                   | `{ durable: true }`                          | api (cliente RPC)             | profissionais (4)                  | `persistent: true`, `contentType: 'application/json'`, `messageId`, `type` = operação, `correlationId` = uuid, `replyTo`, `expiration` = timeout em ms, `timestamp` |
| `consulta-profissionais.resposta.<uuid>`   | `{ durable: true, exclusive: true }` [D11]   | profissionais (no `replyTo`)  | api, na mesma conexão que declarou | `correlationId` igual ao da requisição, `contentType`, `messageId`                                                                     |
| `atualizacoes-projetos`                    | `{ durable: true }`                          | api (observador encaminhador) | projetos (**1**, preserva ordem)    | `persistent: true`, `messageId` = id do evento de domínio do api, `type` = tipo do evento, `correlationId` = `correlacaoId` se houver  |
| `eventos-projetos`                         | `{ durable: true }`                          | projetos                      | notificações (10)                  | `persistent: true`, `messageId` = id novo e estável (guardado em `evento_saida`), `type` = `PROJETO_*`, `correlationId`                |

O nome `atualizacoes-projetos` **não está no PDF** (o PDF só nomeia `consulta-profissionais` e
`eventos-projetos`); ele materializa a seta "Consulta indireta via MQ" do api para o projetos no
diagrama [D3].

Regras de publicação e consumo (implementadas uma vez em T03):

- Quem publica **declara a fila antes** (`assertQueue`) — publicar na exchange padrão para uma fila
  que não existe descarta a mensagem em silêncio.
- Quem responde a um RPC **nunca declara** a fila de retorno: ela é exclusiva da conexão do api e
  declará-la de outra conexão dá `RESOURCE_LOCKED` e fecha o canal.
- Publicação sempre num `ConfirmChannel`, aguardando `waitForConfirms()`.
- Consumo com `noAck: false`; `ack` só depois de todos os observadores terminarem com sucesso.
- Mensagem inválida (JSON quebrado ou fora do contrato): `nack(msg, false, false)` + log `warn`.
- Falha de processamento: espera `RABBITMQ_ATRASO_NOVA_TENTATIVA_MS` (padrão 5000) e faz
  `nack(msg, false, true)` (volta para a fila). Por isso os observadores são idempotentes.
- A requisição RPC leva `expiration` igual ao timeout: se o profissionais estiver fora do ar por mais
  tempo que isso, a consulta vence na fila em vez de ser respondida para ninguém.

### 3.5 Contratos das mensagens

Envelope comum (JSON UTF-8), igual nos três fluxos. Cada par produtor/consumidor tem **cópias
idênticas** destes tipos em `src/contratos/` (T04).

```ts
export const FILAS = {
  CONSULTA_PROFISSIONAIS: 'consulta-profissionais',
  ATUALIZACOES_PROJETOS: 'atualizacoes-projetos',
  EVENTOS_PROJETOS: 'eventos-projetos',
} as const;

export const PREFIXO_FILA_RESPOSTA = 'consulta-profissionais.resposta.';
export const OPCOES_FILA_DURAVEL = { durable: true } as const;
export const OPCOES_FILA_RESPOSTA = { durable: true, exclusive: true } as const;

export type OrigemMensagem = 'cinebridge-api' | 'cinebridge-profissionais' | 'cinebridge-projetos';

export interface Envelope<TTipo extends string, TDados> {
  readonly id: string;
  readonly tipo: TTipo;
  readonly versao: 1;
  readonly ocorridoEm: string;
  readonly origem: OrigemMensagem;
  readonly correlacaoId?: string;
  readonly dados: TDados;
}
```

**Fluxo 1 — `consulta-profissionais` (api → profissionais → fila de retorno)**

```ts
export type OperacaoConsultaProfissionais =
  | { readonly operacao: 'listar-ativos' }
  | { readonly operacao: 'obter-por-ids'; readonly ids: readonly string[] };

export type ConsultaProfissionais = Envelope<'CONSULTA_PROFISSIONAIS', OperacaoConsultaProfissionais>;

export type ResultadoConsultaProfissionais =
  | { readonly sucesso: true; readonly profissionais: readonly ProfissionalCompletoRow[] }
  | { readonly sucesso: false; readonly erro: { readonly codigo: string; readonly mensagem: string } };

export type RespostaProfissionais = Envelope<'RESPOSTA_PROFISSIONAIS', ResultadoConsultaProfissionais>;
```

`ProfissionalCompletoRow` é **o mesmo formato** que o api já entende hoje
(`src/infrastructure/database/mapeadores.ts`, interface `ProfissionalCompletoRow`, convertido para
domínio por `paraProfissional`): colunas de `profissional` em snake_case (`preco_minimo`,
`preco_maximo` e `nota_media` podem vir como string, porque `numeric` sai como texto do `pg`) mais
`competencias`, `avaliacoes`, `historico` e `disponibilidades` agregados por `json_agg`. O
profissionais gera esse formato com a mesma consulta `SELECIONAR_PROFISSIONAIS` de
`src/infrastructure/repositories/repositorio-profissionais-typeorm.ts`.

Se o aluno escolher D5-B ou D5-C, acrescenta-se
`{ operacao: 'buscar-candidatos'; criterios: { papeis: string[]; periodo: { inicio: string; fim: string }; precoMinimoAte: number; excluirIds: string[] } }`,
respondida com a consulta `buscarCandidatos` do mesmo arquivo.

**Fluxo 2 — `atualizacoes-projetos` (api → projetos)**

```ts
export const TIPOS_EVENTO_API = [
  'RECOMENDACAO_GERADA', 'SUBSTITUICAO_SOLICITADA', 'SUBSTITUICAO_INDISPONIVEL', 'MEMBRO_REJEITADO',
  'CONVITE_ENVIADO', 'CONVITE_ACEITO', 'CONVITE_RECUSADO', 'CONVITE_EXPIRADO',
  'REAVALIACAO_SOLICITADA', 'DETALHES_ATUALIZADOS', 'EQUIPE_FORMADA', 'ARQUIVO_ANEXADO',
  'PAGAMENTO_EFETUADO', 'PAGAMENTO_CANCELADO',
] as const;
export type TipoEventoApi = (typeof TIPOS_EVENTO_API)[number];

export interface SnapshotProjeto {
  readonly id: string;
  readonly titulo: string;
  readonly produtorId: string;
  readonly tipoCaptacao: string;
  readonly genero: string;
  readonly duracaoMinutos: number;
  readonly orcamento: number;
  readonly dataInicio: string;
  readonly dataEntrega: string;
  readonly localizacao: { readonly cidade: string; readonly uf: string };
  readonly estrategia: string;
  readonly requisitos: readonly { readonly papel: string; readonly peso: number }[];
  readonly equipeFormadaId?: string;
}

export type AtualizacaoProjeto = Envelope<
  TipoEventoApi,
  { readonly projeto: SnapshotProjeto; readonly evento: Readonly<Record<string, unknown>> }
>;
```

`id`, `tipo`, `ocorridoEm` e `correlacaoId` do envelope são os do evento de domínio do api
(`EventoRecomendacao`, em `src/domain/eventos/evento-recomendacao.ts`); `dados.evento` é o `dados`
desse evento, sem alteração. Os 14 tipos e o formato do `dados` de cada um estão nesse arquivo.

**Fluxo 3 — `eventos-projetos` (projetos → notificações)**

```ts
export type TipoEventoProjeto = 'PROJETO_CRIADO' | 'PROJETO_ATUALIZADO' | 'PROJETO_FINALIZADO';
export type StatusProjeto = 'CRIADO' | 'EM_ANDAMENTO' | 'FINALIZADO';

export interface MetricasProjeto {
  readonly rodadas: number;
  readonly ultimaEstrategia?: string;
  readonly recomendacoesGeradas: number;
  readonly profissionaisRecomendados: number;
  readonly convites: { readonly enviados: number; readonly aceitos: number; readonly recusados: number; readonly expirados: number };
  readonly membrosRejeitados: number;
  readonly substituicoes: number;
  readonly substituicoesIndisponiveis: number;
  readonly reavaliacoes: number;
  readonly arquivos: number;
  readonly pagamentos: { readonly efetuados: number; readonly cancelados: number; readonly valorTotal: number };
  readonly equipeFormada?: {
    readonly equipeId: string;
    readonly custoTotal: number;
    readonly membros: readonly { readonly papel: string; readonly profissionalId: string; readonly custo: number }[];
  };
}

export type EventoProjeto = Envelope<
  TipoEventoProjeto,
  {
    readonly projeto: SnapshotProjeto & { readonly status: StatusProjeto; readonly metricas: MetricasProjeto };
    readonly motivo: TipoEventoApi;
    readonly eventoOrigemId: string;
    readonly detalhe: Readonly<Record<string, unknown>>;
  }
>;
```

Validação na entrada: cada consumidor valida o envelope com TypeBox (`typebox`, já usado pelo api)
antes de notificar os observadores; `detalhe`/`evento` são lidos de forma defensiva.

### 3.6 Fluxo ponta a ponta (etapa 7)

1. Cliente: `POST http://localhost:3000/projetos` (corpo **A** do README).
2. api valida e cria o projeto pela fábrica do tipo (Abstract Factory). O orquestrador pede
   candidatos ao `RepositorioProfissionaisResiliente`; se o cache do cadastro está vazio ou vencido,
   a fonte do cadastro publica `listar-ativos` em `consulta-profissionais` com
   `replyTo = consulta-profissionais.resposta.<uuid>` e aguarda [D5].
3. profissionais (observador `RespondedorConsultaProfissionais`) consulta o `profissionais-db` e
   publica a resposta no `replyTo` com o mesmo `correlationId`. O api recebe, faz `ack`, apaga a fila
   de retorno e monta o cache.
4. api ranqueia, monta as equipes e grava projeto, equipes (com o perfil congelado em
   `membro_equipe.profissional` [D6]) e recomendações no `recomendacoes-db`; responde **201**.
5. O evento `RECOMENDACAO_GERADA` vai para o barramento em memória (Observer da ATVI). O observador
   novo `EncaminhadorEventosProjeto` carrega o projeto, monta o `SnapshotProjeto` e publica em
   `atualizacoes-projetos` (confirmado).
6. projetos (observador `RegistradorCicloVida`) grava/atualiza o registro e as métricas no
   `projetos-db`, publica `PROJETO_CRIADO` em `eventos-projetos` e faz `ack`.
7. notificações (observadores `NotificadorEmail` e `NotificadorInterno`) compõe os avisos (produtor:
   "Projeto registrado"; cada profissional sugerido: "Um produtor tem interesse no seu perfil"),
   grava no `notificacoes-db`, loga "E-mail enviado" e faz `ack`.
8. Verificação: `GET :3002/projetos/{id}`, `GET :3003/notificacoes?projetoId={id}`, UI do RabbitMQ
   e `docker compose logs -f`.

Convite aceito (`POST /convites/{id}/resposta` com `aceito: true`) segue o mesmo caminho a partir do
passo 5 com `CONVITE_ACEITO`, e o produtor recebe "Convite aceito para <papel>".

### 3.7 Ciclo de vida e métricas no `cinebridge-projetos`

Processamento de cada `AtualizacaoProjeto` (observador `RegistradorCicloVida`, prefetch 1):

```
BEGIN
  SELECT * FROM evento_projeto WHERE evento_id = $id FOR UPDATE
  se existe e publicado        -> COMMIT; ack; fim (mensagem repetida)
  se existe e não publicado    -> COMMIT; publica evento_saida; marca publicado; ack; fim
  SELECT * FROM projeto WHERE id = $projetoId FOR UPDATE
  calcula status, métricas e tipo do evento de saída (tabela abaixo)
  INSERT/UPDATE projeto (campos do snapshot só se ocorridoEm >= atualizado_em)
  INSERT evento_projeto (..., evento_saida = envelope EventoProjeto já montado, publicado = false)
COMMIT
publica evento_saida em eventos-projetos (ConfirmChannel)
UPDATE evento_projeto SET publicado = true WHERE evento_id = $id
ack
```

| Situação                                   | Status resultante                         | Evento publicado     |
| ------------------------------------------ | ----------------------------------------- | -------------------- |
| projeto ainda não registrado               | `CRIADO` (`FINALIZADO` se o motivo for `EQUIPE_FORMADA`) | `PROJETO_CRIADO`     |
| registrado e motivo `EQUIPE_FORMADA`       | `FINALIZADO` (grava `finalizado_em`)      | `PROJETO_FINALIZADO` |
| registrado, qualquer outro motivo          | mantém `FINALIZADO` se já estava; senão `EM_ANDAMENTO` | `PROJETO_ATUALIZADO` |

| Motivo (evento do api)      | Efeito em `metricas` (função pura `aplicarEvento`)                                                         |
| --------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `RECOMENDACAO_GERADA`       | `rodadas = max(rodadas, dados.rodada)`, `ultimaEstrategia`, `recomendacoesGeradas += 1`, `profissionaisRecomendados = dados.profissionais.length` |
| `CONVITE_ENVIADO`           | `convites.enviados += 1`                                                                                   |
| `CONVITE_ACEITO`            | `convites.aceitos += 1`                                                                                    |
| `CONVITE_RECUSADO`          | `convites.recusados += 1`                                                                                  |
| `CONVITE_EXPIRADO`          | `convites.expirados += 1`                                                                                  |
| `MEMBRO_REJEITADO`          | `membrosRejeitados += 1`                                                                                   |
| `SUBSTITUICAO_SOLICITADA`   | `substituicoes += 1`                                                                                       |
| `SUBSTITUICAO_INDISPONIVEL` | `substituicoesIndisponiveis += 1`                                                                          |
| `REAVALIACAO_SOLICITADA`    | `reavaliacoes += 1`                                                                                        |
| `DETALHES_ATUALIZADOS`      | nenhuma (só o snapshot)                                                                                    |
| `EQUIPE_FORMADA`            | `equipeFormada = { equipeId, custoTotal, membros }`                                                        |
| `ARQUIVO_ANEXADO`           | `arquivos += 1`                                                                                            |
| `PAGAMENTO_EFETUADO`        | `pagamentos.efetuados += 1`, `pagamentos.valorTotal += dados.valor`                                        |
| `PAGAMENTO_CANCELADO`       | `pagamentos.cancelados += 1`                                                                               |

Se o publish falhar depois do `COMMIT`, a mensagem volta para a fila (nack) e a reentrega cai no
caso "existe e não publicado", que republica o mesmo `evento_saida` (mesmo `id`): é um outbox mínimo.
Duplicatas em `eventos-projetos` são possíveis e o notificações as absorve (seção 3.8).

### 3.8 Regras de notificação no `cinebridge-notificacoes`

- Textos por motivo: **copiar** `comporNotificacoes` de
  `src/application/observers/compositor-notificacoes.ts` do api (mesmos assuntos e corpos), aplicando
  sobre `{ id: eventoOrigemId, tipo: motivo, dados: detalhe }`. Motivos notificáveis:
  `RECOMENDACAO_GERADA`, `CONVITE_ENVIADO`, `CONVITE_ACEITO`, `CONVITE_RECUSADO`, `CONVITE_EXPIRADO`,
  `SUBSTITUICAO_INDISPONIVEL`, `EQUIPE_FORMADA`; os demais não geram aviso.
- Aviso de ciclo de vida, só para `PROJETO_CRIADO`: ao produtor, assunto
  `Projeto registrado: <titulo>`, corpo
  `O projeto <titulo> (<id>) foi registrado no CineBridge com status <status>.`
- Cada aviso sai em dois canais, cada um um **observador** do consumidor: `NotificadorEmail`
  (canal `EMAIL`, simulado: log `info` "E-mail enviado" com destinatário e assunto) e
  `NotificadorInterno` (canal `INTERNA`, a caixa de mensagens).
- Gravação idempotente: `INSERT ... ON CONFLICT ON CONSTRAINT ux_notificacao_entrega DO NOTHING
  RETURNING id`; o "envio" (log) só acontece se a linha foi inserida. `evento_id` é o `id` do
  `EventoProjeto`.

### 3.9 Health checks

Os quatro serviços expõem `GET /health` com o mesmo formato do api atual:

```json
{ "status": "ok", "timestamp": "2026-11-22T12:00:00.000Z", "dependencias": { "postgres": "disponivel", "rabbitmq": "disponivel" } }
```

- **200** quando `postgres` e `rabbitmq` estão disponíveis; **503** com `status: "degradado"` quando
  qualquer um não está. (Hoje o api responde 200 mesmo degradado: precisa mudar.)
- `postgres`: `SELECT 1` com limite de 1 s. `rabbitmq`: conexão aberta e canal ativo.
- O health do api **não** depende do profissionais/projetos (só do próprio banco e do RabbitMQ),
  para não derrubar o api em cascata.
- Compose: `curl -f http://localhost:<porta>/health` nos serviços (a imagem precisa de `curl`),
  `pg_isready -h 127.0.0.1 ...` nos bancos (o `-h 127.0.0.1` evita "pronto" falso durante o init),
  `rabbitmq-diagnostics -q check_port_connectivity` no RabbitMQ.

### 3.10 Estrutura de pastas alvo [D2]

```
atv4/
  docker-compose.yml
  README.md
  requests.http                      fluxo manual da stack inteira (3000 a 3003)
  scripts/verificar-stack.mjs        verificação automática da etapa 7 (T13)
  docker/postgres/init/10-criar-banco-servico.sh
  docs/                              PDF, diagrama, análises anteriores e este plano
  .github/workflows/ci.yml
  .editorconfig .gitattributes .gitignore .nvmrc .prettierrc.json .prettierignore
  servicos/
    cinebridge-api/                  todo o código atual (src, tests, configs) + Dockerfile
    cinebridge-profissionais/
    cinebridge-projetos/
    cinebridge-notificacoes/
```

Estrutura de cada serviço novo (nomes de camada em inglês, como no api):

```
servicos/cinebridge-<nome>/
  Dockerfile  .dockerignore  .env.docker  .env.example  .prettierignore
  package.json  package-lock.json  tsconfig.json  tsconfig.build.json  eslint.config.js  vitest.config.ts
  src/
    main.ts                     composição e inicialização (dist/main.js no container)
    config.ts                   variáveis validadas com TypeBox (padrão de src/config/config.ts do api)
    app.ts                      Fastify: /health e rotas de consulta
    container.ts                composition root
    contratos/                  cópias idênticas dos contratos (T04)
    domain/                     tipos e regras puras
    application/                observadores, casos de uso, ConsultarSaude
    infrastructure/
      banco/                    pool pg, migrações, repositórios SQL, verificador
      mensageria/               conexão, publicador confirmado, consumidor (Sujeito), verificador (T03)
      logging/                  pino
  tests/unit/...
```

### 3.11 Esqueleto do `docker-compose.yml` [D7, D8, D14, D15]

```yaml
services:
  cinebridge-mq:
    image: rabbitmq:3-management-alpine
    container_name: cinebridge-mq
    hostname: cinebridge-mq
    restart: unless-stopped
    environment:
      RABBITMQ_DEFAULT_USER: guest
      RABBITMQ_DEFAULT_PASS: guest
    ports:
      - '${RABBITMQ_PORTA:-5672}:5672'
      - '${RABBITMQ_UI_PORTA:-15672}:15672'
    volumes:
      - rabbitmq-dados:/var/lib/rabbitmq
    networks: [cinebridge-net]
    healthcheck:
      test: ['CMD', 'rabbitmq-diagnostics', '-q', 'check_port_connectivity']
      interval: 10s
      timeout: 10s
      retries: 12
      start_period: 30s

  profissionais-db:
    image: postgres:15-alpine
    container_name: profissionais-db
    restart: unless-stopped
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
      APP_DB_USER: profissionais
      APP_DB_PASSWORD: profissionais
      APP_DB_NAME: cinebridge_profissionais
    ports:
      - '127.0.0.1:${PROFISSIONAIS_DB_PORTA:-5432}:5432'
    volumes:
      - profissionais-dados:/var/lib/postgresql/data
      - ./docker/postgres/init:/docker-entrypoint-initdb.d:ro
    networks: [cinebridge-net]
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -h 127.0.0.1 -p 5432 -U postgres -d $${APP_DB_NAME}']
      interval: 5s
      timeout: 3s
      retries: 20

  # projetos-db (5433), recomendacoes-db (5434), notificacoes-db (5435): iguais, trocando nome,
  # APP_DB_* e volume. recomendacoes-db usa APP_DB_USER=recomendacao, APP_DB_NAME=cinebridge_recomendacao.

  cinebridge-profissionais:
    build: ./servicos/cinebridge-profissionais
    image: cinebridge/profissionais:atv4
    container_name: cinebridge-profissionais
    restart: unless-stopped
    env_file: ./servicos/cinebridge-profissionais/.env.docker
    ports:
      - '${PROFISSIONAIS_PORTA:-3001}:3001'
    depends_on:
      profissionais-db: { condition: service_healthy }
      cinebridge-mq: { condition: service_healthy }
    networks: [cinebridge-net]
    healthcheck:
      test: ['CMD', 'curl', '-f', 'http://localhost:3001/health']
      interval: 10s
      timeout: 5s
      retries: 6
      start_period: 180s

  # cinebridge-projetos (3002) e cinebridge-notificacoes (3003): iguais, com o próprio banco.
  # cinebridge-api (3000): depends_on recomendacoes-db e cinebridge-mq (healthy) e
  # cinebridge-profissionais (healthy), para o cache do cadastro aquecer na subida.

networks:
  cinebridge-net:
    name: cinebridge-net
    driver: bridge

volumes:
  rabbitmq-dados: { name: cinebridge-rabbitmq-dados }
  profissionais-dados: { name: cinebridge-profissionais-dados }
  projetos-dados: { name: cinebridge-projetos-dados }
  recomendacoes-dados: { name: cinebridge-recomendacoes-dados }
  notificacoes-dados: { name: cinebridge-notificacoes-dados }
```

Sem chave `name:` no topo e sem `version:` (compatível com `docker compose` v2 e com o
`docker-compose` v1.29 [D14]). **Não usar `internal: true`** na rede (seção 4.3, item 7).
O `start_period` do profissionais é longo porque a primeira subida semeia 10.000 profissionais [D16].

### 3.12 Modelo de Dockerfile [D1]

```dockerfile
FROM node:22-alpine
WORKDIR /usr/src/app
RUN apk add --no-cache curl
COPY package.json package-lock.json ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev
ENV NODE_ENV=production
EXPOSE 3001
USER node
CMD ["node", "dist/main.js"]
```

Com D1-A a primeira linha vira `FROM node:18-alpine`. `RUN npm run build` é necessário porque o
código é TypeScript (o PDF não proíbe). Sem `HEALTHCHECK` no Dockerfile: o health check fica no
compose, como o PDF pede. `.dockerignore`:

```
node_modules
dist
coverage
tests
.env
.env.*
*.log
Dockerfile
.dockerignore
```

### 3.13 Variáveis de ambiente

Arquivo `servicos/<serviço>/.env.docker` [D8], versionado, só com valores de desenvolvimento:

| Variável                            | api                         | profissionais              | projetos              | notificações              |
| ----------------------------------- | --------------------------- | -------------------------- | --------------------- | ------------------------- |
| `NODE_ENV` / `HOST` / `LOG_LEVEL`   | `production` / `0.0.0.0` / `info` | idem                 | idem                  | idem                      |
| `PORT`                              | 3000                        | 3001                       | 3002                  | 3003                      |
| `DB_HOST`                           | `recomendacoes-db`          | `profissionais-db`         | `projetos-db`         | `notificacoes-db`         |
| `DB_PORT`                           | 5432                        | 5432                       | 5432                  | 5432                      |
| `DB_USER` / `DB_PASSWORD`           | `recomendacao`              | `profissionais`            | `projetos`            | `notificacoes`            |
| `DB_NAME`                           | `cinebridge_recomendacao`   | `cinebridge_profissionais` | `cinebridge_projetos` | `cinebridge_notificacoes` |
| `RABBITMQ_HOST` / `RABBITMQ_PORT`   | `cinebridge-mq` / 5672      | idem                       | idem                  | idem                      |
| `RABBITMQ_USER` / `RABBITMQ_PASSWORD` / `RABBITMQ_VHOST` | `guest` / `guest` / `/` | idem       | idem                  | idem                      |
| específicas                         | `WEB_CONCURRENCY=4`, `CACHE_TTL_MS=60000`, `CADASTRO_TIMEOUT_MS=15000`, `DB_POOL_MAX=40`, `DB_TIMEOUT_MS=5000`, `ARMAZENAMENTO_PROVEDOR=s3`, `PAGAMENTO_PROVEDOR=stripe`, `PROFISSIONAIS_PROVEDOR=interno`, `DECORADORES=cache,auditoria,compressao`, `CACHE_RECOMENDACOES_TTL_MS=60000`, `CACHE_RECOMENDACOES_MAXIMO=500` | `SEED_AO_INICIAR=true`, `SEED_PROFISSIONAIS=10000`, `SEED_SEMENTE=2026`, `RABBITMQ_PREFETCH=4` | `RABBITMQ_PREFETCH=1` | `RABBITMQ_PREFETCH=10` |

`servicos/<serviço>/.env.example`: mesmas chaves para rodar fora do Docker (`DB_HOST=localhost`,
`DB_PORT` = porta do host do banco (5432 a 5435), `RABBITMQ_HOST=localhost`). A conexão AMQP usa a
forma de objeto do `amqplib.connect({ protocol: 'amqp', hostname, port, username, password, vhost,
heartbeat: 30 })`, o que evita ter de codificar o vhost `/` como `%2F` numa URL.

---

## 4. Estado atual e gap analysis

### 4.1 Estado atual (commit `dcbfbe2`)

- **Um serviço Node 22** (`cinebridge-recomendacao`, Fastify 5, TypeBox 1, TypeORM 1.1, pino 10),
  em cluster (`WEB_CONCURRENCY`), com todo o domínio: projetos, equipes, convites, recomendações,
  **cadastro de profissionais** (tabelas no mesmo banco, cache resiliente com disjuntor),
  notificações (observadores `NotificadorEmail`/`NotificadorInterno` com canais simulados),
  auditoria, arquivos e pagamentos.
- **Observer** via `BarramentoEventosEmMemoria` (EventEmitter). `PublicadorIntegracao` "publica"
  `EQUIPE_FORMADA` para `gerenciamento-projetos.equipe-formada` e `financeiro.equipe-formada` num
  publicador **em memória** que só loga.
- `docker-compose.yml`: `postgres:18-alpine` (porta 5434 no host, volume `cinebridge-pgdata`
  montado em `/var/lib/postgresql`, init `10-recomendacao.sh`) e o serviço `recomendacao` (porta 3000),
  rede `cinebridge`, chave `name: cinebridge`.
- `Dockerfile`: `node:22-alpine`, multi-stage, `WORKDIR /app`, `npm ci`, `HEALTHCHECK` com `fetch`,
  `CMD` roda `preparar.js` (migrações + seed de 10 mil profissionais) e `cluster.js`.
- `GET /health` existe, mas responde **200 mesmo com status "degradado"**, com dependências
  `postgres` e `cadastro-profissionais`; não há RabbitMQ.
- `package.json`: `engines.node >=22.12.0`; nenhuma dependência de `amqplib`.
- Testes: unitários, integração com PostgreSQL (schema `teste_integracao`), desempenho e demo;
  `tests/integration/saude.test.ts` exige **PostgreSQL ≥ 18**; 8 arquivos de integração semeiam
  profissionais no banco do api com `RepositorioProfissionaisTypeorm`.
- CI (`.github/workflows/ci.yml`): lint/tipos/build/unitários em Ubuntu 24.04 e Windows (Node 22 e
  24), integração com PostgreSQL e subida da stack Docker com `curl /health`.
- README da ATVIII (763 linhas), apontando para o repositório `atv3`.

**Evidência para D1** (tirada do `package-lock.json`): dependências de produção exigem Node ≥ 20 —
`typeorm 1.1.1` (`^20.19 || ^22.13 || >=24.11`), `@faker-js/faker 10.6.0` (`^20.19 || ...`),
`find-my-way 9.9.0` do Fastify (`>=20`), `thread-stream 4.2.0` do pino (`>=20`), `yargs 18.2.0`,
`content-disposition 3.0.0` (`>=22`). O código usa `process.loadEnvFile` (Node ≥ 20.12) em
`src/config/config.ts`. Ferramentas: `vitest 5` (`^22.12 || ^24`), `eslint 10` (`^20.19 || ...`).
Node 18 está sem suporte desde 30/04/2025.

### 4.2 Gap por requisito

| Req.        | Existe hoje                                             | Precisa mudar                                                                 | Precisa criar                                                            | Tarefas            |
| ----------- | ------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------ |
| R1          | 2 containers                                            | —                                                                             | 9 containers                                                             | T11, T12           |
| R2, RI2     | o api inteiro                                           | tirar cadastro de profissionais e avisos genéricos; ligar no RabbitMQ         | —                                                                        | T08, T09, T10      |
| R3          | cadastro dentro do api                                  | —                                                                             | serviço `cinebridge-profissionais`                                       | T02, T05           |
| R4          | nada (projeto só existe no api)                         | —                                                                             | serviço `cinebridge-projetos`                                            | T02, T06           |
| R5          | observadores com canais simulados no api                | api deixa de enviar os avisos genéricos em produção                           | serviço `cinebridge-notificacoes`                                        | T02, T07, T10      |
| R6, R19     | nada                                                    | —                                                                             | `cinebridge-mq` no compose                                               | T12                |
| R7, R23, R27| api lê profissionais direto do próprio banco            | fonte do cadastro passa a ser RPC                                             | cliente RPC, respondedor                                                 | T03, T05, T09      |
| R8, R28, R29| EventEmitter em memória                                 | —                                                                             | encaminhador no api, ciclo de vida no projetos, consumidor no notificações | T06, T07, T10    |
| R9, R40     | 1 banco com tudo                                        | api perde as tabelas de profissional (migração nova)                          | 3 bancos novos                                                           | T05–T07, T09, T12  |
| R10, R21    | rede `cinebridge`                                       | renomear para `cinebridge-net`, `driver: bridge`                              | —                                                                        | T12                |
| R11, R38    | README cita Docker Desktop e Node                       | incluir `docker-compose --version`, Windows 10 e Ubuntu 24.04.3               | —                                                                        | T15                |
| R12, R16    | 1 Dockerfile                                            | o do api                                                                      | 3 Dockerfiles                                                            | T11                |
| R13         | `node:22-alpine`                                        | [D1]                                                                          | —                                                                        | T11 (+T17)         |
| R14         | `/app`, `npm ci`, CMD em shell                          | `/usr/src/app`, `npm install`, `CMD ["node","dist/main.js"]`                  | `src/main.ts` no api                                                     | T08, T11           |
| R15         | `.env.example` único                                    | —                                                                             | `.env.docker` e `.env.example` por serviço                               | T02, T08, T12      |
| R17, R20    | compose com 2 serviços                                  | reescrever                                                                    | —                                                                        | T12                |
| R18         | `postgres:18-alpine`                                    | 15-alpine; volume em `/var/lib/postgresql/data`; teste "PG ≥ 18"              | volumes novos                                                            | T09, T12           |
| R22         | não se aplica (monolito)                                | —                                                                             | toda a mensageria                                                        | T03–T10            |
| R24, R25    | —                                                       | —                                                                             | `amqplib`, `RABBITMQ_HOST=cinebridge-mq`                                 | T02, T03, T12      |
| R26         | —                                                       | —                                                                             | filas duráveis, confirms, ack manual                                     | T03                |
| R30         | Observer em memória no api                              | —                                                                             | consumidores como `Sujeito` com observadores                             | T03, T05–T07       |
| R31         | `/health` sempre 200, sem RabbitMQ                      | 503 quando degradado; dependências `postgres` + `rabbitmq`                    | `/health` nos 3 novos                                                    | T02, T05–T08       |
| R32, R33    | `HEALTHCHECK` com `fetch` no Dockerfile; `pg_isready` em 1 banco | mover para o compose com `curl`                                       | `curl` nas imagens; 4 `pg_isready`                                       | T11, T12           |
| R34, R35    | sobe 2 containers                                       | logs de conexão claros                                                        | —                                                                        | T03, T05–T10, T12  |
| R36, R37    | —                                                       | —                                                                             | script de verificação, instruções                                        | T13, T15, T16      |
| R39         | 3000 e 5434                                             | —                                                                             | demais portas                                                            | T12                |
| R41         | —                                                       | —                                                                             | caminhos exatos da seção 3.4                                             | T03–T10            |
| RA1         | README da ATVIII                                        | seção a seção (seção 7)                                                       | seção "ATVIV"                                                            | T15                |

### 4.3 Divergências e tensões (PDF × diagrama × código)

| #  | Divergência                                                                                                                                                         | Qual prevalece / dúvida                                                                                                                                                                                           |
| -- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1  | Container do RabbitMQ: PDF "cinebridge-mq"; diagrama "RabbitMQ"                                                                                                     | **PDF** (é o host exigido na etapa 4). O diagrama só rotula o componente.                                                                                                                                         |
| 2  | Bancos: PDF nomeia `profissionais-db` e `projetos-db` "e assim por diante"; diagrama traz também `recomendacoes-db` (5434) e `notificacoes-db` (5435)              | **Diagrama** completa o PDF: 4 bancos.                                                                                                                                                                            |
| 3  | Portas dos bancos e do RabbitMQ só aparecem no diagrama                                                                                                            | **Diagrama**; são portas do **host** (na rede, todos usam 5432).                                                                                                                                                  |
| 4  | Diagrama liga o api ao projetos ("Consulta indireta via MQ"); o PDF não descreve essa troca, mas a etapa 7 exige que "o projeto é registrado no serviço de projetos" a partir da requisição ao api | Precisa de um caminho api → projetos via MQ que o PDF não nomeia. Proposta: fila `atualizacoes-projetos` **[D3]**.                                                                                                |
| 5  | PDF diz que o notificações é acionado por "geração de uma recomendação ou a aceitação de um convite" (eventos que nascem no api); a etapa 5 e o diagrama dizem que ele consome `eventos-projetos` do projetos | Proposta fiel ao diagrama: os eventos do api passam pelo projetos, que publica `PROJETO_*` com o motivo **[D4]**.                                                                                               |
| 6  | Diagrama: notificações "Persiste notificações"; PDF não fala em persistir avisos                                                                                   | **Diagrama**: notificações grava os avisos no `notificacoes-db`.                                                                                                                                                  |
| 7  | PDF: rede "interna" que "isolaremos da rede externa"; mas também exige portas mapeadas no host para todos os serviços (inclusive bancos) e a UI em `localhost:15672` | `internal: true` no Docker impede o acesso pelas portas publicadas, então não dá para cumprir as duas coisas ao pé da letra. Proposta: rede `bridge` comum (definida pelo usuário, isolada da rede `bridge` padrão) e portas dos bancos presas em `127.0.0.1` **[D7]**. |
| 8  | PDF: `node:18-alpine`; código atual: Node ≥ 22.12 (dependências exigem ≥ 20)                                                                                       | **Conflito real** **[D1]**.                                                                                                                                                                                        |
| 9  | PDF: `postgres:15-alpine`; código/testes atuais: PostgreSQL 18                                                                                                      | **PDF**: trocar para 15 (custo baixo: imagem, caminho do volume, um teste).                                                                                                                                        |
| 10 | PDF usa `docker-compose` (v1, com hífen); Docker atual usa `docker compose` (v2)                                                                                    | Suportar os dois no README; compose sem recursos exclusivos da v2 **[D14]**.                                                                                                                                       |
| 11 | PDF: `npm install` e `CMD npm start`/`node dist/main.js`; Dockerfile atual: `npm ci` e `CMD` em shell com dois comandos                                            | **PDF**: `npm install` e `CMD ["node", "dist/main.js"]` (migrações rodam dentro do `main.ts`).                                                                                                                    |
| 12 | PDF: health check com `curl`; imagens `alpine` não trazem `curl`                                                                                                   | Instalar `curl` (`apk add --no-cache curl`) para seguir o exemplo do PDF.                                                                                                                                          |
| 13 | PDF: o recomendador consulta o profissionais "para obter a lista de candidatos para cada projeto"; código atual usa um cache do cadastro inteiro (RNF01/RNF02 das atividades anteriores) | **[D5]**: consulta a cada recomendação é mais literal, cache alimentado pela fila preserva o desempenho medido.                                                                                                   |
| 14 | PDF: "processo separado ou thread"; Node tem um event loop por processo                                                                                             | Consumidor no mesmo processo, assíncrono **[D10]**.                                                                                                                                                                |
| 15 | PDF: profissionais "gerencia todo o cadastro"; as etapas não pedem rotas de cadastro                                                                               | **[D9]**.                                                                                                                                                                                                          |

---

## 5. Decisões em aberto (o aluno responde antes da execução)

### 5.1 Bloqueantes

| ID | Pergunta | Opções | Recomendação e motivo |
| -- | -------- | ------ | --------------------- |
| **D1** | Qual imagem base Node nos Dockerfiles? | **A)** `node:18-alpine`, literal, com a tarefa T17 rebaixando as dependências do api (Fastify 4, `@fastify/type-provider-typebox` 4 com `@sinclair/typebox` — muda os imports e a API de `Type.Enum` em todos os schemas —, TypeORM 0.3, pino 9, faker 9, Vitest 3, ESLint 9, troca de `process.loadEnvFile`). **B)** `node:22-alpine` (mesma major do `.nvmrc`, do `engines` e do CI), com o desvio justificado no README. | **B.** Node 18 está sem suporte desde 30/04/2025 e as dependências de produção atuais não instalam/rodam nele (evidência na seção 4.1). A opção A custa uma tarefa alta e arrisca regressão nas ATVI–ATVIII. **Risco de nota:** um corretor que confira a primeira linha ao pé da letra. Se o aluno preferir zerar esse risco, escolha A. |
| **D2** | Como organizar o repositório? | **A)** `servicos/<container>/` simétrico, cada serviço com `package.json`, `package-lock.json`, `Dockerfile` próprios; o código atual vai para `servicos/cinebridge-api/`. **B)** api fica na raiz e só os 3 novos vão para `servicos/`. **C)** Um pacote só com 4 pontos de entrada e 4 Dockerfiles. | **A.** Deixa visível "4 microsserviços, 4 Dockerfiles, 4 `.env`", segue o roteiro do Dockerfile do PDF por serviço e não mistura dependências. B mexe menos no api, mas fica assimétrico. C reaproveita código, porém cada imagem leva o código dos outros serviços. |
| **D3** | Como o projetos passa a conhecer os projetos criados no api? | **A)** O api encaminha cada evento de domínio com um snapshot do projeto pela fila `atualizacoes-projetos`; o projetos é dono do registro, do ciclo de vida e das métricas e publica `eventos-projetos`. O api mantém o próprio estado de orquestração (equipes, convites, rodadas). **B)** O projetos vira dono do agregado `Projeto` inteiro e o api lê/grava o projeto por RPC (`consulta-projetos`). | **A.** É assíncrona de verdade (o api funciona com o projetos fora do ar; as mensagens esperam na fila durável) e mexe pouco no domínio das ATVI–ATVIII. B reescreve o repositório de projetos do api, o versionamento otimista e boa parte dos testes. |
| **D4** | Por onde passam as notificações? | **A)** Só por `eventos-projetos` (api → projetos → notificações), como no diagrama. **B)** O api publica também numa fila própria consumida pelo notificações. | **A.** O diagrama só liga o notificações ao projetos ("Dispara notificações via MQ"). Recomendação gerada e convite aceito chegam como `PROJETO_CRIADO/ATUALIZADO` com `motivo`. |
| **D5** | Como o api consulta profissionais? | **A)** O cache atual do cadastro (`RepositorioProfissionaisResiliente`, com disjuntor e timeout) passa a ser alimentado por RPC `listar-ativos` na fila; no Docker o TTL cai para 60 s. **B)** RPC `buscar-candidatos` a cada recomendação (literal, mas respostas de vários MB por requisição e perda do desempenho medido nas atividades anteriores). **C)** B com A como reserva quando o profissionais estiver fora. | **A.** Mantém os resultados de desempenho (RNF01/RNF02) e a tolerância a falhas, e continua cumprindo "sempre que precisar consultar, publica na fila". **Atenção:** com o cache quente, um `POST` isolado pode não gerar mensagem nova; a evidência fica na subida e a cada vencimento do TTL. Se o aluno quiser ver uma consulta por requisição na UI, escolha C. |

### 5.2 Com padrão recomendado (responder só se discordar)

| ID  | Pergunta | Recomendação (padrão) | Alternativa |
| --- | -------- | --------------------- | ----------- |
| D6  | Como o api remonta os membros das equipes sem a tabela `profissional`? | Congelar o perfil do profissional em `membro_equipe.profissional` (`jsonb`, formato `ProfissionalCompletoRow`) ao gravar; leitura não depende do profissionais | Reidratar por RPC `obter-por-ids` a cada leitura (projeto fica indisponível se o profissionais cair) |
| D7  | Rede e exposição | Uma rede `cinebridge-net` (`bridge`, sem `internal: true`); portas dos bancos em `127.0.0.1`; serviços e RabbitMQ em todas as interfaces | Todas as portas em `0.0.0.0`; ou duas redes (incompatível com portas dos bancos no host) |
| D8  | Arquivo de ambiente por serviço | `servicos/<s>/.env.docker` versionado (só valores de desenvolvimento) no `env_file`, mais `.env.example` para rodar fora do Docker | `.env` versionado com exceção no `.gitignore` (conflita com o `.env` local, que o código carrega sozinho); ou `.env` não versionado (`env file not found` num clone novo) |
| D9  | Rotas REST dos serviços novos | `/health` + consultas (`GET /profissionais/{id}`, `GET /profissionais?papel=`, `GET /projetos/{id}`, `GET /projetos?produtorId=`, `GET /notificacoes?destinatarioId=&projetoId=`), úteis para verificar a etapa 7 | Acrescentar `POST /profissionais` (opcional, "gerencia todo o cadastro") |
| D10 | Consumidor em processo separado ou "thread" | No mesmo processo do servidor HTTP, assíncrono no event loop | Processo separado no mesmo container |
| D11 | Fila de retorno | Uma por requisição: `consulta-profissionais.resposta.<uuid>`, `durable` + `exclusive`, apagada depois da resposta ou do timeout | Uma por instância do api, casando por `correlationId` |
| D12 | Avisos por tipo de projeto (produto "notificador" da Abstract Factory, ATVII) | Continuam no api, na caixa local (`mensagem_interna`, rota `GET /mensagens/{id}`); só os avisos genéricos (compositor da ATVI) vão para o notificações | Migrar tudo para o notificações (mexe na Abstract Factory e nos testes da ATVII) |
| D13 | Testes dos serviços novos | Unitários das regras (ciclo de vida, compositor, respondedor, mensageria com dublês) + verificação ponta a ponta por script | Exigir cobertura de 80% também nos novos; ou nenhum teste |
| D14 | Compatibilidade com `docker-compose` v1 | Compose sem `name:` no topo e sem recursos só da v2; README recomenda Compose v2 e mostra os dois comandos | Só Compose v2 (pode manter `name: cinebridge`) |
| D15 | Volume para o RabbitMQ | Sim (`/var/lib/rabbitmq`, com `hostname` fixo), para mensagens persistentes sobreviverem a `down`/`up` | Sem volume |
| D16 | Tamanho do seed de profissionais | Manter 10.000 (paridade com as medições anteriores), configurável por `SEED_PROFISSIONAIS` | Reduzir (por exemplo 2.000) para subir mais rápido e encolher a resposta do `listar-ativos` |

---

## 6. Tarefas de execução

Legenda de complexidade: **baixa** = mecânica ou repetitiva, com modelo pronto neste plano;
**média** = exige atenção a detalhes e testes, mas o desenho já está decidido aqui; **alta** =
concorrência, consistência entre serviços ou refatoração com muitos pontos de quebra.

### T00 — Respostas do aluno às decisões

- **Objetivo:** registrar D1–D16 (no mínimo D1–D5).
- **Saída:** um bloco "Decisões tomadas" acrescentado ao fim deste arquivo (pelo aluno ou a pedido
  dele).
- **Complexidade:** — (humano).

### T01 — Reestruturar o repositório em `servicos/` [D2-A]

- **Objetivo:** mover o código atual para `servicos/cinebridge-api/` sem mudar comportamento.
- **Requisitos:** R12 (prepara), RI2.
- **Arquivos:**
  - Mover para `servicos/cinebridge-api/`: `src/`, `tests/`, `package.json`, `package-lock.json`,
    `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`, `eslint.config.js`, `Dockerfile`,
    `.dockerignore`, `.env.example`.
  - Copiar `.prettierignore` para `servicos/cinebridge-api/.prettierignore` (o Prettier só lê o
    `.prettierignore` da pasta onde roda; o `.prettierrc.json` da raiz continua valendo).
  - Ficam na raiz: `README.md`, `docker-compose.yml`, `docker/`, `docs/`, `requests.http`,
    `.github/`, `.editorconfig`, `.gitattributes`, `.gitignore`, `.nvmrc`, `.prettierrc.json`,
    `.prettierignore`.
  - Alterar `servicos/cinebridge-api/package.json`: `name` → `cinebridge-api`; `repository`,
    `bugs`, `homepage` → `atv4`; remover os scripts `docker:up`, `docker:down`, `docker:logs`,
    `docker:reset` (a stack é operada da raiz); `db:up` → `docker compose -f ../../docker-compose.yml up -d --wait postgres`
    e `db:down` → `docker compose -f ../../docker-compose.yml stop postgres` (T08 troca `postgres`
    por `recomendacoes-db` depois que T12 existir).
- **Passo a passo:** 1) criar a pasta; 2) mover com `Move-Item`/`mv`; 3) ajustar o `package.json`;
  4) em `servicos/cinebridge-api`, rodar `npm ci`, `npm run lint`, `npm run typecheck`,
  `npm run build`, `npm run test:unit`, `npm run demo`; 5) com o compose antigo da raiz, subir só o
  banco (`npm run db:up`), copiar `.env.example` para `.env` e rodar `npm run test:int`.
- **Aceite:** todos os comandos acima passam como antes; a raiz não tem mais `src/`, `tests/`,
  `package.json`.
- **Verificar:** `git status` mostra renomeações; `ls servicos/cinebridge-api`.
- **Depende de:** T00 (D2). **Paralelo:** não (todas as outras dependem dela).
- **Complexidade:** **baixa** — movimentação mecânica; os imports relativos não mudam porque `src` e
  `tests` andam juntos.

### T02 — Esqueleto dos três serviços novos

- **Objetivo:** criar `servicos/cinebridge-profissionais`, `-projetos` e `-notificacoes` com
  ferramentas, configuração, logger, Fastify, `/health` genérico e `main.ts`, prontos para T03–T07.
- **Requisitos:** R3, R4, R5 (base), R15, R24, R31 (base), RI1.
- **Arquivos (em cada um dos 3):** `package.json`, `package-lock.json` (gerado por `npm install`),
  `tsconfig.json`, `tsconfig.build.json`, `eslint.config.js`, `vitest.config.ts`, `.prettierignore`,
  `.env.example`, `src/main.ts`, `src/config.ts`, `src/app.ts`, `src/container.ts`,
  `src/infrastructure/logging/logger.ts`, `src/application/consultar-saude.ts`,
  `src/application/ports/verificador-dependencia.ts`, `src/infrastructure/banco/pool.ts`,
  `src/infrastructure/banco/migrador.ts`, `src/infrastructure/banco/verificador-banco.ts`,
  `tests/unit/consultar-saude.test.ts`, `tests/unit/app.test.ts`.
- **Passo a passo:**
  1. `package.json`: `"type": "module"`, `"private": true`, `engines.node` igual ao do api
     (`>=22.12.0`, ou o de T17 se D1-A), scripts `dev` (`tsx watch src/main.ts`), `build`
     (`rimraf dist && tsc -p tsconfig.build.json`), `start` (`node dist/main.js`), `typecheck`,
     `lint` (`eslint . --max-warnings=0 && prettier --check .`), `format`, `test` (`vitest run`),
     `test:unit`, `coverage`.
  2. Dependências com as **mesmas majors do api**: `fastify`, `@fastify/type-provider-typebox`,
     `typebox`, `pino`, `pg`, `amqplib`; no profissionais também `@faker-js/faker`. Dev:
     `typescript`, `@types/node`, `@types/pg`, `@types/amqplib`, `vitest`, `@vitest/coverage-v8`,
     `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-config-prettier`, `prettier`, `tsx`,
     `rimraf`, `pino-pretty`. Rodar `npm install` para gerar o `package-lock.json`.
  3. `tsconfig*.json` e `eslint.config.js`: copiar os do api (mantendo a regra `sem-comentarios`).
     `vitest.config.ts`: projeto `unit` (`tests/unit/**/*.test.ts`), cobertura em `src/**/*.ts`
     excluindo `src/main.ts` [D13].
  4. `config.ts`: seguir o padrão de `servicos/cinebridge-api/src/config/config.ts` (TypeBox,
     `Value.Default` + `Value.Convert` + `Value.Check`, `carregarArquivoEnv` com
     `process.loadEnvFile`). Chaves: `NODE_ENV`, `HOST`, `PORT` (padrão 3001/3002/3003), `LOG_LEVEL`,
     `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_POOL_MAX`, `DB_TIMEOUT_MS`,
     `RABBITMQ_HOST`, `RABBITMQ_PORT`, `RABBITMQ_USER`, `RABBITMQ_PASSWORD`, `RABBITMQ_VHOST`,
     `RABBITMQ_PREFETCH`, `RABBITMQ_RECONEXAO_MS` (2000), `RABBITMQ_ATRASO_NOVA_TENTATIVA_MS` (5000);
     no profissionais também `SEED_AO_INICIAR`, `SEED_PROFISSIONAIS`, `SEED_SEMENTE`.
  5. `logger.ts`: copiar a ideia de `src/infrastructure/logging/opcoes-logger.ts` do api (JSON em
     produção, `pino-pretty` em desenvolvimento).
  6. `pool.ts`: `new Pool({ host, port, user, password, database, max, connectionTimeoutMillis })`.
     `migrador.ts`: cria `migracoes`, aplica uma lista ordenada `{ id, sql }` em transação,
     registra cada `id`. `verificador-banco.ts`: `nome = 'postgres'`, `SELECT 1` com limite de 1 s.
  7. `consultar-saude.ts`: copiar `ConsultarSaude` do api. `app.ts`: Fastify com TypeBox e
     `GET /health` que responde **200** se `status === 'ok'` e **503** caso contrário (mesmo corpo).
  8. `main.ts`: carrega config, cria logger e container, aplica migrações (lista vazia por
     enquanto), sobe o HTTP em `HOST:PORT`, loga "ouvindo na porta N", encerra com SIGINT/SIGTERM.
  9. `.env.example` com as chaves da seção 3.13 para uso local.
- **Aceite:** em cada serviço, `npm run lint`, `typecheck`, `build`, `test:unit` passam;
  `npm run dev` sobe e `GET /health` responde (503 sem banco).
- **Depende de:** T01. **Paralelo:** com T12 (arquivos disjuntos).
- **Complexidade:** **baixa** — boilerplate repetido três vezes a partir de modelos do api.

### T03 — Módulo de mensageria com `amqplib` (referência única)

- **Objetivo:** implementar e testar uma vez o código de RabbitMQ e colocar cópias idênticas nos
  serviços que precisam dele.
- **Requisitos:** R7, R22, R23, R24, R25, R26, R30, R31 (parte RabbitMQ), R35.
- **Arquivos (`src/infrastructure/mensageria/` de cada serviço):**

  | Arquivo                       | api | profissionais | projetos | notificações | Conteúdo                                                                                       |
  | ----------------------------- | --- | ------------- | -------- | ------------ | ---------------------------------------------------------------------------------------------- |
  | `conexao-rabbitmq.ts`         | x   | x             | x        | x            | conecta com novas tentativas, `ConfirmChannel`, reconexão, avisa quem precisa reassinar         |
  | `verificador-rabbitmq.ts`     | x   | x             | x        | x            | `VerificadorDependencia` com `nome = 'rabbitmq'`                                               |
  | `publicador-confirmado.ts`    | x   | x             | x        |              | `publicar(fila, envelope, propriedades)` e `responder(replyTo, correlationId, envelope)`       |
  | `consumidor-fila.ts`          |     | x             | x        | x            | `Sujeito` de mensagens: observadores, validação, ack/nack, reassinatura                         |
  | `cliente-rpc.ts`              | x   |               |          |              | requisição com fila de retorno única, timeout e limpeza                                        |

  No api os arquivos ficam em `servicos/cinebridge-api/src/infrastructure/mensageria/rabbitmq/`
  (a pasta `messaging/` com o barramento em memória continua). Testes em `tests/unit/...` de cada
  serviço, com um **dublê de canal/conexão** (não precisa de RabbitMQ). No api, adicionar `amqplib` e
  `@types/amqplib` ao `package.json`.
- **Contratos de classe (nomes sugeridos):**

  ```ts
  export interface ConfigRabbitMQ { host: string; porta: number; usuario: string; senha: string; vhost: string; heartbeatS: number }

  export class ConexaoRabbitMQ {
    constructor(config: ConfigRabbitMQ, logger: Logger, opcoes?: { intervaloReconexaoMs?: number; conectar?: typeof amqplib.connect });
    iniciar(): Promise<void>;                 // tenta até conseguir; loga "Conectado ao RabbitMQ em host:porta"
    canal(limiteMs?: number): Promise<ConfirmChannel>; // espera reconexão até o limite, senão rejeita
    get conectada(): boolean;
    aoConectar(ouvinte: (canal: ConfirmChannel) => Promise<void>): void; // chamado na 1ª conexão e em cada reconexão
    encerrar(): Promise<void>;
  }

  export interface MensagemRecebida<T> { readonly conteudo: T; readonly propriedades: MessageProperties; readonly reentregue: boolean }
  export interface ObservadorMensagem<T> { readonly nome: string; atualizar(mensagem: MensagemRecebida<T>): Promise<void> }
  export interface SujeitoMensagens<T> { adicionarObservador(o: ObservadorMensagem<T>): void; removerObservador(o: ObservadorMensagem<T>): void }

  export class ConsumidorFila<T> implements SujeitoMensagens<T> {
    constructor(conexao: ConexaoRabbitMQ, opcoes: { fila: string; prefetch: number; validar: (valor: unknown) => valor is T; atrasoNovaTentativaMs: number }, logger: Logger);
    iniciar(): Promise<void>; // assertQueue durável, prefetch, consume noAck:false; loga "Consumindo a fila X"
    parar(): Promise<void>;
    get ativo(): boolean;
  }

  export class PublicadorConfirmado {
    publicar(fila: string, corpo: object, propriedades: { messageId: string; type: string; correlationId?: string; expiration?: string; replyTo?: string }): Promise<void>;
    responder(replyTo: string, correlationId: string, corpo: object): Promise<void>; // não declara a fila
  }

  export class ClienteRpc {
    constructor(conexao: ConexaoRabbitMQ, opcoes: { filaRequisicao: string; prefixoResposta: string; timeoutMs: number }, logger: Logger);
    solicitar<TResposta>(corpo: object, tipo: string): Promise<TResposta>;
  }
  ```
- **Passo a passo (pontos que não podem faltar):**
  1. `ConexaoRabbitMQ`: `amqplib.connect({ protocol: 'amqp', hostname, port, username, password, vhost, heartbeat })`;
     escuta `error` e `close`; em queda, agenda nova tentativa a cada `intervaloReconexaoMs` e, ao
     reconectar, chama todos os ouvintes de `aoConectar`. Nas versões recentes de `@types/amqplib`
     o retorno de `connect` se chama `ChannelModel` (antes `Connection`): conferir a versão instalada.
  2. `ConsumidorFila`: `assertQueue(fila, { durable: true })`, `prefetch`, `consume(..., { noAck: false })`;
     `JSON.parse` + `validar`; inválida → `nack(msg, false, false)` + `warn`; válida → notifica todos
     os observadores com `Promise.allSettled`; todos ok → `ack`; algum falhou → `error`, espera
     `atrasoNovaTentativaMs`, `nack(msg, false, true)`. Reassina a fila em `aoConectar`.
  3. `PublicadorConfirmado.publicar`: `assertQueue(fila, { durable: true })` (memorizar as já
     declaradas por canal), `sendToQueue` com `persistent: true`, `contentType: 'application/json'`,
     `contentEncoding: 'utf-8'`, `timestamp`; `await canal.waitForConfirms()`.
     `responder`: `sendToQueue(replyTo, ..., { correlationId, contentType })` sem `assertQueue`.
  4. `ClienteRpc.solicitar`: `correlationId = randomUUID()`; `filaResposta = prefixo + correlationId`;
     `assertQueue(filaRequisicao, { durable: true })`; `assertQueue(filaResposta, { durable: true, exclusive: true })`;
     `consume(filaResposta, ...)` no **mesmo canal**; publica com `replyTo`, `correlationId`,
     `expiration: String(timeoutMs)`, `persistent: true`, `type`; resolve quando chega a mensagem com o
     mesmo `correlationId` (`ack`); timeout rejeita com erro de "serviço indisponível"; no `finally`
     `cancel(consumerTag)` e `deleteQueue(filaResposta)` ignorando erro.
  5. `VerificadorRabbitMQ.verificar()`: `conexao.conectada` e, para quem consome, `consumidor.ativo`.
  6. Logs (R35): conexão, queda, reconexão, fila consumida, mensagem inválida, falha de observador,
     timeout de RPC — sempre com `fila`, `messageId`, `correlationId`.
- **Testes mínimos:** consumidor faz `ack` quando todos os observadores terminam; `nack` com
  reentrega quando um falha; `nack` sem reentrega para JSON inválido; publicador espera o confirm e
  declara a fila uma vez; cliente RPC resolve pela `correlationId` certa, ignora outra, expira no
  timeout e apaga a fila de retorno nos dois casos; conexão reassina após queda.
- **Aceite:** lint/typecheck/testes passam nos 4 serviços; os arquivos copiados são idênticos entre
  serviços (conferir com `diff`).
- **Depende de:** T02 (pastas e dependências), T01. **Paralelo:** com T04 e T11 (arquivos disjuntos).
- **Complexidade:** **alta** — reconexão, confirms, ack/nack, correlação de RPC concorrente e
  limpeza de filas; erro aqui quebra todos os serviços.

### T04 — Contratos de mensagens

- **Objetivo:** transcrever os contratos da seção 3.5 e os esquemas TypeBox de validação, em cópias
  idênticas nos dois lados de cada fila.
- **Requisitos:** R23, R27, R28, R29, R41.
- **Arquivos:**
  - `src/contratos/mensageria.ts` (envelope, `FILAS`, prefixo, opções de fila) nos 4 serviços.
  - `src/contratos/consulta-profissionais.ts` no api e no profissionais (inclui `ProfissionalCompletoRow`).
  - `src/contratos/atualizacoes-projetos.ts` no api e no projetos.
  - `src/contratos/eventos-projetos.ts` no projetos e no notificações.
  - Cada arquivo exporta os tipos **e** as funções `ehConsultaProfissionais`, `ehRespostaProfissionais`,
    `ehAtualizacaoProjeto`, `ehEventoProjeto` (`Value.Check` de um esquema TypeBox) usadas como
    `validar` no `ConsumidorFila`.
  - Testes unitários de cada validador (aceita exemplo válido, recusa sem `id`, `tipo` desconhecido,
    `versao` ≠ 1).
- **Aceite:** `diff` entre as cópias de cada contrato não mostra diferença; testes passam.
- **Depende de:** T02. **Paralelo:** com T03 e T11.
- **Complexidade:** **média** — é transcrição, mas qualquer divergência entre produtor e consumidor
  só aparece em tempo de execução.

### T05 — Serviço `cinebridge-profissionais`

- **Objetivo:** cadastro de profissionais no próprio banco, com seed, consumidor de
  `consulta-profissionais` e rotas de consulta.
- **Requisitos:** R3, R7, R9, R23, R27, R30, R31, R35, R40.
- **Arquivos (em `servicos/cinebridge-profissionais/src/`):**
  - `infrastructure/banco/migracoes.ts`: migração `001-cadastro-profissionais` com o DDL das 5
    tabelas e índices copiado das linhas 4–64 do arquivo de migração inicial do api.
  - `infrastructure/banco/repositorio-profissionais.ts`: `listarAtivos()`, `obterPorIds(ids)`,
    `contar()`, `salvarLote(linhas)`, `listarResumo(papel?, limite)`, usando a consulta
    `SELECIONAR_PROFISSIONAIS` copiada de `repositorio-profissionais-typeorm.ts` do api (devolve
    `ProfissionalCompletoRow[]`). Inserção em lote com `INSERT ... SELECT * FROM unnest(...)` ou
    multi-`VALUES` em blocos de 500.
  - `infrastructure/banco/gerador-cadastro.ts` e `semeador.ts`: gerador **sem classes de domínio**,
    produzindo linhas diretamente, com `Faker({ locale: [pt_BR, base] })` e semente
    `SEED_SEMENTE`; copiar de `src/infrastructure/database/seeds/gerador-cadastro.ts` do api as
    constantes `CIDADES`, `GENEROS`, `PRECO_POR_PAPEL`, `INICIO_AGENDA`, `FIM_AGENDA` e as regras de
    sorteio; trocar `competenciasDoPapel` pela tabela do **Apêndice A**; calcular
    `nota_media = round(média, 2)` e `total_avaliacoes`. O semeador roda só se
    `SEED_AO_INICIAR=true` **e** a tabela estiver vazia, e loga a quantidade.
  - `application/respondedor-consulta-profissionais.ts`: `ObservadorMensagem<ConsultaProfissionais>`;
    exige `replyTo` e `correlationId` (sem eles: `warn` e descarta); executa a operação; responde
    `RespostaProfissionais` com `sucesso: true` ou `sucesso: false` + `erro` (sem relançar, para não
    reprocessar uma consulta que já tem resposta); loga operação, quantidade e duração.
  - `api/rotas.ts`: `GET /health`, `GET /profissionais/:id` (404 se não existir),
    `GET /profissionais?papel=&limite=` (limite padrão 20, máximo 100, ordenado por `nota_media DESC`).
  - `container.ts`/`main.ts`: pool → migrações → seed → `ConexaoRabbitMQ.iniciar()` →
    `ConsumidorFila` de `consulta-profissionais` (prefetch `RABBITMQ_PREFETCH`) com o respondedor →
    HTTP. `/health` com `VerificadorBanco` + `VerificadorRabbitMQ`.
  - `.env.example` (local: `DB_PORT=5432`).
- **Testes:** respondedor (listar, obter por ids, sem `replyTo`, erro de banco vira `sucesso: false`),
  gerador (determinístico pela semente, campos dentro dos `CHECK`), rotas com repositório falso.
- **Aceite:** com o compose (T12) no ar, a UI do RabbitMQ mostra consumidor em
  `consulta-profissionais`; o log mostra "Seed profissionais: 10000 registros" na primeira subida;
  `GET :3001/profissionais?papel=DIRETOR` devolve lista; `/health` 200.
- **Depende de:** T03, T04. **Paralelo:** com T06, T07, T08 (pastas disjuntas).
- **Complexidade:** **média** — porta SQL e gerador já existentes; o RPC usa o módulo pronto de T03.

### T06 — Serviço `cinebridge-projetos`

- **Objetivo:** registro e ciclo de vida dos projetos, consumo de `atualizacoes-projetos` e
  publicação de `eventos-projetos` com idempotência.
- **Requisitos:** R4, R8, R9, R28, R30, R31, R35, R40, R41.
- **Arquivos (em `servicos/cinebridge-projetos/src/`):**
  - `infrastructure/banco/migracoes.ts`: DDL da seção 3.3 (`projeto`, `evento_projeto`).
  - `domain/ciclo-vida.ts`: funções puras `metricasIniciais()`, `aplicarEvento(metricas, motivo, dados)`
    e `decidirTransicao(existente | undefined, motivo)` → `{ status, tipoEventoSaida }`, segundo as
    tabelas da seção 3.7.
  - `infrastructure/banco/repositorio-projetos.ts`: `processarAtualizacao(atualizacao)` em transação
    (algoritmo da seção 3.7), `marcarPublicado(eventoId)`, `obter(id)` (com os últimos 50 eventos),
    `listar(filtros)`.
  - `application/registrador-ciclo-vida.ts`: `ObservadorMensagem<AtualizacaoProjeto>` que chama o
    repositório, publica o `evento_saida` em `eventos-projetos` com `PublicadorConfirmado` e marca
    publicado; loga projeto, motivo, status e evento de saída.
  - `api/rotas.ts`: `GET /health`, `GET /projetos/:id` (404), `GET /projetos?produtorId=&status=&limite=`.
  - `container.ts`/`main.ts`: migrações → conexão → consumidor de `atualizacoes-projetos` com
    **prefetch 1** → HTTP.
- **Testes:** `aplicarEvento` para os 14 motivos; transições (novo → `CRIADO`/`PROJETO_CRIADO`;
  `EQUIPE_FORMADA` → `FINALIZADO`/`PROJETO_FINALIZADO`; depois de finalizado continua `FINALIZADO` e
  publica `PROJETO_ATUALIZADO`); mensagem repetida já publicada não publica de novo; repetida não
  publicada republica o mesmo `id`; snapshot mais antigo não sobrescreve campos mais novos.
- **Aceite:** depois de um `POST :3000/projetos`, `GET :3002/projetos/{id}` devolve `status`
  `CRIADO`, `metricas.rodadas >= 1`; a fila `eventos-projetos` mostra publicações.
- **Depende de:** T03, T04. **Paralelo:** com T05, T07, T08.
- **Complexidade:** **alta** — consistência entre banco e fila (outbox mínimo), idempotência,
  ordenação e regras de ciclo de vida.

### T07 — Serviço `cinebridge-notificacoes`

- **Objetivo:** consumir `eventos-projetos`, compor e gravar avisos em dois canais observadores.
- **Requisitos:** R5, R8, R9, R29, R30, R31, R35, R40.
- **Arquivos (em `servicos/cinebridge-notificacoes/src/`):**
  - `infrastructure/banco/migracoes.ts`: DDL da seção 3.3 (`notificacao`).
  - `domain/compositor-notificacoes.ts`: cópia de `comporNotificacoes` do api (mesmos textos),
    adaptada para receber `{ id, tipo: motivo, dados: detalhe }` com leitura defensiva dos campos,
    mais o aviso de `PROJETO_CRIADO` da seção 3.8.
  - `infrastructure/banco/repositorio-notificacoes.ts`: `registrar(aviso, canal)` com
    `ON CONFLICT ... DO NOTHING RETURNING id` (devolve se inseriu), `listar({ destinatarioId, projetoId, canal, limite })`.
  - `application/notificador-email.ts` e `application/notificador-interno.ts`: dois
    `ObservadorMensagem<EventoProjeto>`; o de e-mail loga `info` "E-mail enviado" (canal, destinatário,
    assunto, `correlationId`) **só quando inseriu**.
  - `api/rotas.ts`: `GET /health`, `GET /notificacoes?destinatarioId=&projetoId=&canal=&limite=`
    (limite padrão 50, máximo 200, mais recentes primeiro).
  - `container.ts`/`main.ts`: migrações → conexão → `ConsumidorFila` de `eventos-projetos`
    (prefetch 10) com **os dois observadores registrados** → HTTP.
- **Testes:** compositor para cada motivo (mesmos textos do api) e para `PROJETO_CRIADO`; os dois
  observadores recebem a mesma mensagem; falha de um faz a mensagem voltar e a repetição não duplica
  aviso nem log de e-mail.
- **Aceite:** depois de um `POST :3000/projetos`, `GET :3003/notificacoes?projetoId={id}` traz o aviso
  ao produtor e aos profissionais sugeridos, nos canais `EMAIL` e `INTERNA`; o log mostra "E-mail enviado".
- **Depende de:** T03, T04. **Paralelo:** com T05, T06, T08.
- **Complexidade:** **média** — regras prontas no api; o cuidado é a idempotência.

### T08 — api: RabbitMQ na composição, `/health` 200/503 e `main.ts`

- **Objetivo:** preparar o api para a mensageria sem ainda trocar a fonte de profissionais.
- **Requisitos:** R14, R25, R31, R35.
- **Arquivos (em `servicos/cinebridge-api/`):**
  - `src/config/config.ts`: chaves `RABBITMQ_HOST` (padrão `localhost`), `RABBITMQ_PORT` (5672),
    `RABBITMQ_USER` (`guest`), `RABBITMQ_PASSWORD` (`guest`), `RABBITMQ_VHOST` (`/`),
    `RABBITMQ_RECONEXAO_MS` (2000), `RABBITMQ_PUBLICACAO_TIMEOUT_MS` (5000); novo bloco
    `config.mensageria`. Atualizar `tests/unit/config/config.test.ts`.
  - `src/container.ts`: `OpcoesContainer` ganha `conexaoMensageria?` (para testes injetarem um
    dublê); o container cria `ConexaoRabbitMQ` **sem conectar no construtor**; `ConsultarSaude`
    passa a receber `[VerificadorBanco, VerificadorRabbitMQ]` (sai `cadastro-profissionais`);
    `encerrar()` fecha a conexão.
  - `src/server.ts`: depois de `container.conexao.garantir()`, `await container.mensageria.iniciar()`
    em segundo plano (não bloqueia o `listen`); o aquecimento do cadastro continua como está.
  - `src/api/routes/saude.routes.ts` e `src/api/schemas/saude.schema.ts`: responder 503 quando
    `status !== 'ok'`; documentar 200 e 503 no Swagger.
  - `src/main.ts` (novo): se `cluster.isPrimary`, aplica as migrações (lógica de
    `src/infrastructure/database/scripts/preparar.ts`, **sem** seed); depois `await import('./cluster.js')`.
    `package.json`: `"start": "node dist/main.js"`; `db:up`/`db:down` → serviço `recomendacoes-db`.
  - `.env.example`: chaves `RABBITMQ_*` com `localhost`.
  - Testes: `tests/unit/api/app.test.ts` (health degradado → **503**), testes do verificador e da
    composição.
- **Aceite:** testes unitários e de integração do api passam; com o RabbitMQ parado, `/health` → 503
  e volta a 200 quando ele sobe.
- **Depende de:** T03 (arquivos de mensageria do api), T01. **Paralelo:** com T05–T07 (pastas
  disjuntas); **não** com T09/T10.
- **Complexidade:** **média** — mudanças pontuais em composição, rota e entrada, com testes a ajustar.

### T09 — api: cadastro de profissionais pela fila e banco sem tabelas de profissional [D5-A, D6-A]

- **Objetivo:** o api deixa de ter o cadastro: consulta o profissionais por RPC e congela o perfil
  dos membros da equipe.
- **Requisitos:** R2, R7, R9, R18 (teste), R22, R23, R40, RI2.
- **Arquivos (em `servicos/cinebridge-api/`):**
  - `src/infrastructure/repositories/cadastro-profissionais-remoto.ts` (novo): implementa
    `CadastroInterno` (`src/application/ports/adaptador-profissional.ts`): `listarAtivos()` → RPC
    `listar-ativos`; `obterPorIds(ids)` → RPC `obter-por-ids`; ambos convertem com `paraProfissional`;
    resposta `sucesso: false` vira erro; `salvarTodos()` rejeita com `ErroAplicacao`
    (`OPERACAO_NAO_SUPORTADA`, "O cadastro de profissionais é gerenciado pelo cinebridge-profissionais").
  - `src/infrastructure/adaptadores/profissional/fonte-cadastro-adaptada.ts`: tornar o `espelho`
    **opcional** (sem espelho, perfis externos não são gravados); os testes da ATVIII que verificam o
    espelho continuam passando um.
  - `src/container.ts`: `repositorioProfissionais` (TypeORM) sai; entra `cadastroInterno`
    (`CadastroProfissionaisRemoto` em produção; `opcoes.cadastroProfissionais` em testes, normalmente
    `new RepositorioProfissionaisMemoria(cadastroDaApi())`); `FonteCadastroAdaptada` sem espelho;
    `RepositorioProjetosTypeorm` sem a dependência de profissionais.
  - `src/infrastructure/database/migrations/1790600000000-separar-cadastro-profissionais.ts` (novo,
    registrado em `migrations/index.ts`): `ALTER TABLE membro_equipe ADD COLUMN profissional jsonb`;
    preencher a partir das tabelas atuais com a mesma agregação de `SELECIONAR_PROFISSIONAIS`;
    `ALTER COLUMN profissional SET NOT NULL`; `DROP CONSTRAINT IF EXISTS membro_equipe_profissional_id_fkey`;
    `DROP TABLE disponibilidade, participacao_projeto, avaliacao, competencia, profissional`.
    `down`: recria as tabelas vazias (DDL da migração inicial, sem a FK) e remove a coluna.
  - `src/infrastructure/database/schemas/projeto.schema.ts`: coluna `profissional` (`jsonb`) em
    `MembroEquipeSchema`. `schemas/index.ts`: tirar os 5 schemas de profissional de `entidades`
    (manter os **tipos** `*Row` usados por `ProfissionalCompletoRow`, movendo-os se preciso).
  - `src/infrastructure/database/mapeadores.ts`: `deProfissionalCompleto(profissional)` →
    `ProfissionalCompletoRow`; `deProjeto` grava o perfil em cada membro.
  - `src/infrastructure/repositories/repositorio-projetos-typeorm.ts`: `obter()` monta o mapa de
    profissionais com `paraProfissional(membro.profissional)`; o construtor perde o parâmetro de
    profissionais.
  - Remover do api: `repositorio-profissionais-typeorm.ts`, `seeds/index.ts`, `scripts/semear.ts`,
    script `seed` do `package.json`, a contagem de profissionais e o seed em `preparar.ts`.
    **Manter** `seeds/gerador-cadastro.ts` (usado por `tests/perf/precisao.ts` e
    `tests/unit/application/precisao.test.ts`).
  - Testes: nos 8 arquivos de `tests/integration/` que fazem
    `new RepositorioProfissionaisTypeorm(banco).salvarTodos(...)`, passar o cadastro em memória por
    `criarContainer(config, logger, { relogio, cadastroProfissionais, conexaoMensageria })`;
    `repositorios.test.ts` perde os testes do repositório de profissionais (eles agora são do
    serviço novo) e ganha um teste de que o perfil congelado volta igual; `saude.test.ts` passa a
    exigir PostgreSQL **≥ 15** e testa 200/503; novos unitários para `CadastroProfissionaisRemoto`
    com um `ClienteRpc` falso.
- **Passo a passo sugerido:** migração e mapeadores → repositório de projetos → cadastro remoto →
  container → testes → remoção do código morto → cobertura.
- **Aceite:** `npm run lint`, `typecheck`, `test`, `coverage` (≥ 80%) e `demo` passam no api; o
  `recomendacoes-db` não tem tabela `profissional`; com a stack no ar, `POST /projetos` devolve
  equipes e o log do profissionais mostra a consulta `listar-ativos`.
- **Depende de:** T08, T04 (contrato `consulta-profissionais`). **Paralelo:** não com T08/T10.
- **Complexidade:** **alta** — muda persistência, migração, composição e muitos testes de integração
  do serviço principal; risco de regressão nas ATVI–ATVIII.

### T10 — api: encaminhar eventos de projeto para o `cinebridge-projetos` [D3-A, D4-A, D12-A]

- **Objetivo:** cada evento de domínio do api chega ao projetos pela fila `atualizacoes-projetos`; o
  api para de enviar os avisos genéricos em produção.
- **Requisitos:** R5, R8, R22, R41.
- **Arquivos (em `servicos/cinebridge-api/`):**
  - `src/application/observers/encaminhador-eventos-projeto.ts` (novo): `Observador` com
    `interesses = TODOS_OS_EVENTOS`; depende de `RepositorioProjetos` e de uma porta
    `PublicadorAtualizacoesProjeto` (nova, em `src/application/ports/`); carrega o projeto, monta o
    `SnapshotProjeto` e publica o `AtualizacaoProjeto` (envelope com `id`, `tipo`, `ocorridoEm`,
    `correlacaoId` do evento).
  - `src/infrastructure/mensageria/rabbitmq/publicador-atualizacoes-projeto.ts` (novo): implementa a
    porta com `PublicadorConfirmado` na fila `atualizacoes-projetos`, esperando a reconexão até
    `RABBITMQ_PUBLICACAO_TIMEOUT_MS`; se falhar, lança (o barramento já loga "Observador falhou").
  - `src/container.ts`: nova função `criarObservadoresProducao(...)` usada só por `criarContainer`:
    `AuditoriaRecomendacao`, `AtualizadorComposicao`, `EncaminhadorEventosProjeto` e
    `new PublicadorIntegracao(canais.publicador, ['financeiro.equipe-formada'])` (o tópico de
    projetos agora é real). **Não** registrar `NotificadorEmail` nem `NotificadorInterno` em
    produção. `criarObservadores` (usada pelos testes e pela demo) **não muda**.
  - As classes `NotificadorEmail`, `NotificadorInterno`, `PublicadorIntegracao`,
    `compositor-notificacoes.ts` **ficam** no api: são usadas pela demonstração e pelos testes do
    Observer da ATVI.
  - Testes: encaminhador publica um envelope por evento com snapshot correto; erro de publicação não
    derruba os outros observadores; composição de produção não contém os notificadores genéricos.
- **Aceite:** com a stack no ar, `POST /projetos` gera publicação em `atualizacoes-projetos` (UI) e
  o projeto aparece em `GET :3002/projetos/{id}`; `GET :3000/mensagens/produtor-1` continua
  mostrando os avisos do notificador do tipo.
- **Depende de:** T09, T04. **Paralelo:** não com T08/T09.
- **Complexidade:** **média** — o desenho está definido; é um observador novo, um adaptador e a
  troca da lista de observadores.

### T11 — Dockerfiles [D1]

- **Objetivo:** um Dockerfile por serviço seguindo o roteiro do PDF.
- **Requisitos:** R12, R13, R14, R16, R32 (`curl`).
- **Arquivos:** `servicos/<4 serviços>/Dockerfile` e `.dockerignore` (modelo da seção 3.12);
  `EXPOSE` 3000/3001/3002/3003. O Dockerfile do api substitui o multi-stage atual (sai o
  `HEALTHCHECK` e o `CMD` em shell).
- **Aceite:** `docker build servicos/<s>` termina; `docker run --rm cinebridge/<s>:atv4 curl --version`
  funciona; `grep -E '^(FROM|WORKDIR|COPY|RUN npm install|EXPOSE|CMD)' servicos/*/Dockerfile` mostra
  o roteiro nos 4.
- **Depende de:** T02 (serviços novos), T08 (`main.ts` do api). **Paralelo:** com T03/T04 para os
  serviços novos.
- **Complexidade:** **baixa** — modelo pronto, repetido quatro vezes.

### T12 — `docker-compose.yml`, arquivos de ambiente e init do PostgreSQL

- **Objetivo:** orquestrar os 9 containers conforme a seção 3.11.
- **Requisitos:** R1, R6, R9, R10, R15, R17–R21, R25, R32–R34, R37, R39.
- **Arquivos:** `docker-compose.yml` (reescrito); `servicos/<4>/.env.docker` (seção 3.13);
  `docker/postgres/init/10-criar-banco-servico.sh` (generalização de `10-recomendacao.sh` lendo
  `APP_DB_USER`, `APP_DB_PASSWORD`, `APP_DB_NAME`, com `set -e`) e remoção do `10-recomendacao.sh`;
  raiz `.env.example` (opcional) documentando as portas de host substituíveis.
- **Passo a passo:** escrever o compose completo a partir do esqueleto (quatro bancos, quatro
  serviços, RabbitMQ), conferir `env_file` de cada serviço, `depends_on` com `service_healthy`,
  `restart: unless-stopped`, `container_name` igual ao nome do serviço, volumes com `name:` novos (não
  reaproveitar `cinebridge-pgdata`, que é do PostgreSQL 18).
- **Aceite:** `docker compose config` sem erro; `docker compose up -d --build` deixa os 9
  `healthy`; `docker network inspect cinebridge-net` lista os 9; login `guest/guest` em
  `http://localhost:15672`; `psql -h 127.0.0.1 -p 5433 -U projetos cinebridge_projetos` conecta.
- **Depende de:** T01 (estrutura). Validação completa depende de T05–T11. **Paralelo:** com T02–T07.
- **Complexidade:** **média** — muitos detalhes que só falham em execução (caminho do volume do PG15,
  `pg_isready -h`, `hostname` do RabbitMQ, portas, ordem de subida).

### T13 — Verificação ponta a ponta e `requests.http`

- **Objetivo:** provar a etapa 7 com um comando que roda igual no Windows e no Ubuntu.
- **Requisitos:** R36, R37, R38.
- **Arquivos:** `scripts/verificar-stack.mjs` (Node puro, `fetch`, sem dependências; URLs por
  variável de ambiente com padrão `localhost`); `requests.http` (seções novas para 3001, 3002, 3003 e
  para a API de gerenciamento do RabbitMQ).
- **O script faz, com tempo limite e mensagem clara em cada passo:**
  1. espera `GET /health` = 200 em 3000, 3001, 3002 e 3003;
  2. `POST :3000/projetos` com o corpo **A** do README (datas em 2027) → 201 com equipes;
  3. consulta `GET :3002/projetos/{id}` até achar o registro (status e métricas);
  4. consulta `GET :3003/notificacoes?projetoId={id}` até haver avisos nos canais `EMAIL` e `INTERNA`;
  5. `GET http://localhost:15672/api/queues/%2F/<fila>` com `guest:guest` para
     `consulta-profissionais`, `atualizacoes-projetos` e `eventos-projetos`: `durable: true`,
     `consumers >= 1`, `message_stats.publish >= 1`;
  6. imprime um resumo e sai com código 1 se algo falhar.
- **Aceite:** com a stack no ar, `node scripts/verificar-stack.mjs` termina com sucesso no Windows
  (PowerShell) e no Ubuntu.
- **Depende de:** T04 (formatos), rotas de T05–T07. **Paralelo:** pode ser escrita junto com T05–T07;
  validada em T16.
- **Complexidade:** **média** — esperas assíncronas, API de gerenciamento e diferenças de plataforma.

### T14 — CI para a nova estrutura

- **Objetivo:** manter o CI verde com quatro serviços.
- **Requisitos:** R38 (evidência), manutenção.
- **Arquivo:** `.github/workflows/ci.yml`.
- **Conteúdo:** job `qualidade` com matriz `os: [ubuntu-24.04, windows-latest]`, `node: [22, 24]`
  (ajustar se D1-A), `servico: [cinebridge-api, cinebridge-profissionais, cinebridge-projetos, cinebridge-notificacoes]`,
  `defaults.run.working-directory: servicos/${{ matrix.servico }}`, `cache-dependency-path` do
  lockfile do serviço; `npm ci`, `lint`, `typecheck`, `build`, `test:unit`; para o api também
  `test:desempenho` e `demo` (`if: matrix.servico == 'cinebridge-api'`). Job `integracao` (api):
  `docker compose up -d --wait recomendacoes-db` na raiz, `.env` a partir do `.env.example`,
  `npm run coverage`. Job `stack-docker`: `docker compose up -d --build --wait`,
  `node scripts/verificar-stack.mjs`, `docker compose logs` se falhar, `docker compose down -v`.
- **Aceite:** o YAML é válido; os comandos de cada job rodam localmente.
- **Depende de:** T01, T02, T12, T13. **Paralelo:** com T15.
- **Complexidade:** **média** — matriz e caminhos novos; só se confirma de verdade no GitHub.

### T15 — README da ATVIV

Detalhada na seção 7. **Depende de:** T16 para os números; o rascunho pode começar após T12.
**Complexidade:** **média** — muito conteúdo, preservando estrutura e estilo e sem inventar números.

### T16 — Verificação final e coleta de números

- **Objetivo:** executar o checklist da seção 9 e coletar os números que o README vai citar.
- **Passos:** em cada serviço `npm ci && npm run lint && npm run typecheck && npm run build && npm test`
  (api também `coverage`, `test:desempenho`, `demo`); na raiz `docker compose down -v`,
  `docker compose up -d --build`, `docker compose ps` até 9 `healthy`, `docker compose logs -f`
  (conferir mensagens de conexão), `node scripts/verificar-stack.mjs`, UI do RabbitMQ; teste de
  falha (parar `cinebridge-notificacoes`, fazer um `POST`, ver mensagens prontas em
  `eventos-projetos`, subir de novo e ver o consumo); repetir no Ubuntu 24.04 (ou WSL Ubuntu).
- **Coletar:** número de testes por serviço, cobertura do api, tempo até tudo `healthy`, tamanho
  das imagens, versões (`docker --version`, `docker compose version`).
- **Depende de:** todas. **Complexidade:** **média** — execução extensa e diagnóstico de falhas.

### T17 — (só se D1-A) Compatibilidade com `node:18-alpine`

- **Objetivo:** fazer api e serviços novos instalarem, compilarem, passarem nos testes e rodarem em
  Node 18.
- **Escopo:** rebaixar no api `fastify` 5→4, `@fastify/swagger` 9→8, `@fastify/swagger-ui` 6→4/5
  (compatível com Fastify 4), `@fastify/type-provider-typebox` 6→4 com `@sinclair/typebox` 0.3x
  (trocar imports de `typebox` e `typebox/value` em `config.ts` e em todos os schemas, revendo
  `Type.Enum`), `typeorm` 1.1→0.3, `pino` 10→9, `@faker-js/faker` 10→9, `vitest` 5→3, `eslint`
  10→9, `rimraf` 6→5, `@types/node` 18; trocar `process.loadEnvFile` por leitura manual do `.env`;
  `engines.node` `>=18.20`; `.nvmrc` e CI com Node 18 (e 22). Os serviços novos já nascem com essas
  versões.
- **Aceite:** tudo do T16 passando com Node 18.
- **Depende de:** T01; antes de T02 e T03. **Complexidade:** **alta** — rebaixamento de várias majors
  com mudanças de API em código já testado.

### Resumo das tarefas

| ID  | Título                                              | Complexidade | Depende de          | Paralelo com          |
| --- | --------------------------------------------------- | ------------ | ------------------- | --------------------- |
| T00 | Decisões do aluno                                    | —            | —                   | —                     |
| T01 | Reestruturar em `servicos/`                          | baixa        | T00                 | —                     |
| T17 | (D1-A) Compatibilidade Node 18                       | alta         | T01                 | T12                   |
| T02 | Esqueleto dos 3 serviços novos                       | baixa        | T01 (T17)           | T12                   |
| T12 | Compose, `.env.docker`, init PostgreSQL              | média        | T01                 | T02–T07               |
| T03 | Mensageria `amqplib`                                 | alta         | T02                 | T04, T11              |
| T04 | Contratos de mensagens                               | média        | T02                 | T03, T11              |
| T11 | Dockerfiles                                          | baixa        | T02, T08 (api)      | T03, T04              |
| T05 | `cinebridge-profissionais`                           | média        | T03, T04            | T06, T07, T08         |
| T06 | `cinebridge-projetos`                                | alta         | T03, T04            | T05, T07, T08         |
| T07 | `cinebridge-notificacoes`                            | média        | T03, T04            | T05, T06, T08         |
| T08 | api: RabbitMQ, `/health` 503, `main.ts`              | média        | T03                 | T05–T07               |
| T09 | api: cadastro pela fila, perfil congelado, migração  | alta         | T08, T04            | T05–T07               |
| T10 | api: encaminhar eventos ao projetos                  | média        | T09, T04            | T05–T07, T13          |
| T13 | Script ponta a ponta e `requests.http`               | média        | T04                 | T05–T10               |
| T14 | CI                                                   | média        | T01, T02, T12, T13  | T15                   |
| T15 | README                                               | média        | T16 (números)       | T14                   |
| T16 | Verificação final                                    | média        | todas               | —                     |

---

## 7. Tarefa do README (T15), seção por seção

Pedido explícito do aluno: **atualizar para a ATVIV sem perder a estrutura**: mesmas seções, mesma
ordem, mesmo estilo. O padrão já estabelecido é cada atividade ganhar a **sua** seção (como
"Tipos de projeto (ATVII)" e "Integrações, serviços e decoradores (ATVIII)") e a sua subseção em
"Requisitos atendidos". A ATVIV segue esse padrão.

Regras de estilo a preservar:

- Português, frases diretas, tom técnico com o humor de cinema só nos blocos finais ("Cena",
  "Tomada", "Elenco").
- Títulos `##` para seções e `###` para subseções; `---` separando os blocos grandes (mesmas posições
  de hoje).
- Tabelas para quase tudo (com cabeçalho e alinhamento do Prettier); blocos `bash` e `json`;
  citações `>` para avisos; negrito para números-chave; caminhos em crase.
- Emojis só nos dois `<details>` do fim (🎬, 🎞️).
- Comandos que funcionam no PowerShell e no Ubuntu, com a variante do PowerShell em comentário
  quando precisa (`curl.exe`, `Copy-Item`).
- Rodar `npx prettier --write README.md` (com o `.prettierrc.json` da raiz) no final.
- **Nenhum número sem medição** (testes, cobertura, tempos): usar os coletados em T16.

| Seção atual (ordem)                                    | Manter                                                                                    | Reescrever / acrescentar para a ATVIV                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Título `# CineBridge — ...` + parágrafo de abertura    | formato "CineBridge — <subtítulo>", parágrafo curto                                       | Subtítulo para a plataforma (ex.: "Recomendação e Orquestração de Equipes em Microsserviços"); abertura descreve os 4 microsserviços + RabbitMQ; o parágrafo "Primeiro microsserviço [...] os próximos serão containers independentes" vira o que foi feito.                                                                                                 |
| Linha "**Atividades ATVI, ATVII e ATVIII**" + tabela   | tabela "Atividade / O que entrega"                                                        | "ATVI a ATVIV"; nova linha **ATVIV**: containerização em 4 microsserviços com PostgreSQL próprio, RabbitMQ (`amqplib`), health checks e Docker Compose.                                                                                                                                                                                                       |
| `## Tecnologias`                                       | tabela "Versão"                                                                           | PostgreSQL **15**; acrescentar RabbitMQ 3 (management), `amqplib`, `pg` (serviços novos), Docker Compose (v2, compatível com `docker-compose`); Node conforme D1.                                                                                                                                                                                              |
| `## O que precisa estar instalado na máquina`          | as duas tabelas e o "Para conferir"                                                       | Docker Desktop no Windows 10/11 (WSL 2) e Docker Engine + plugin Compose no Ubuntu 24.04.3+ e derivadas (R11, R38); comandos `docker --version`, `docker compose version` e `docker-compose --version`; portas livres: 3000–3003, 5432–5435, 5672, 15672; Node só para testes/desenvolvimento.                                                              |
| `## Como executar`                                     | bloco de clone e subida, nota `>` sobre containers antigos, tabela de endereços, parágrafo "o comando sobe..." | URL `atv4`; `docker compose up -d --build` (e `docker-compose up -d`); nota: parar a stack da ATVIII antes (containers `cinebridge-recomendacao` e `cinebridge-postgres` usam 3000/5434) e que o volume antigo do PostgreSQL 18 não é reaproveitado; tabela com os 4 serviços, Swagger, UI do RabbitMQ (`guest/guest`) e os 4 bancos; "sobe 9 containers"; o seed agora é do profissionais. |
| `### Conferir se subiu`                                | bloco `bash` + exemplo `json`                                                             | `docker compose ps` (9 `healthy`), `curl` nos 4 `/health`, JSON com `postgres` e `rabbitmq`; `docker compose logs -f` e o que procurar nos logs.                                                                                                                                                                                                             |
| `### Testar pela API`                                  | Swagger e `requests.http`                                                                 | Acrescentar "Verificar o fluxo completo": `node scripts/verificar-stack.mjs` e o roteiro manual da etapa 7 (POST, projetos, notificações, UI do RabbitMQ, teste de falha com um serviço parado).                                                                                                                                                            |
| `### Parar`                                            | igual                                                                                     | `docker compose down` / `down -v` (apaga os 4 bancos e o RabbitMQ).                                                                                                                                                                                                                                                                                           |
| `### Executar fora do Docker (desenvolvimento)`        | bloco de comandos                                                                         | Subir só infraestrutura (`docker compose up -d cinebridge-mq recomendacoes-db ...`), `.env` de cada serviço a partir do `.env.example`, `npm run dev` em cada pasta.                                                                                                                                                                                         |
| `## Os dez padrões de projeto`                         | tabela inteira e texto do `SistemaRecomendacao`                                           | Caminhos passam a começar em `servicos/cinebridge-api/`; linha do **Observer** cita também os consumidores do RabbitMQ (`ConsumidorFila` como `Sujeito`) nos serviços novos; comando `npm run demo` dentro da pasta do api.                                                                                                                               |
| `## Tipos de projeto (ATVII)`                          | integral                                                                                  | só caminhos (`src/container.ts` → `servicos/cinebridge-api/src/container.ts`) e a menção de que os avisos por tipo continuam no api [D12].                                                                                                                                                                                                                   |
| `## Integrações, serviços e decoradores (ATVIII)`      | integral                                                                                  | Corrigir o item "Perfis externos são espelhados na tabela `profissional` [...]": agora o perfil fica congelado em `membro_equipe` e o cadastro interno vem do `cinebridge-profissionais`.                                                                                                                                                                    |
| **nova** `## Containers e mensageria (ATVIV)`          | mesmo formato das seções ATVII/ATVIII (texto, tabelas, "Decisões de projeto:")             | Tabela de containers (porta, banco, imagem, papel); tabela de filas (nome, quem publica, quem consome, durável, confirmação); o fluxo da etapa 7 em passos numerados; health checks; Observer nos consumidores; "Decisões de projeto" com D1–D16 e o desvio do Node, se houver; imagem `docs/diagrama-4.png`. Posição: logo depois da seção ATVIII, antes do `---` de "Como executar os testes". |
| `## Como executar os testes`                           | bloco de comandos, tabela de camadas, parágrafo de cobertura e CI, tabela de comandos      | Comandos por serviço (`cd servicos/<s>`); contagens e cobertura **medidas** em T16; "PostgreSQL 18" → 15; CI com a matriz por serviço e o job da stack com `verificar-stack.mjs`.                                                                                                                                                                              |
| `## Endpoints`                                         | todas as subseções do api (tabelas, corpos, erros, validações)                            | Nova subseção para os serviços novos (3001, 3002, 3003) e para a UI/API do RabbitMQ; linha `/health` com 200/503; nota de que "cadastro indisponível" agora inclui o profissionais fora do ar.                                                                                                                                                                |
| `## Arquitetura`                                       | parágrafo de camadas e a árvore em bloco de texto                                         | Árvore da raiz (`servicos/`, `docker-compose.yml`, `docker/`, `scripts/`) + árvore de um serviço; remover "A troca do EventEmitter por RabbitMQ é uma nova implementação da porta Sujeito" e descrever o que foi feito.                                                                                                                                        |
| `## Requisitos atendidos`                              | subseções ATVI, ATVII, ATVIII intactas (só caminhos)                                      | Nova `### ATVIV` com a tabela "Tarefa do enunciado / Onde / Verificação" cobrindo R1–R41 (agrupando linhas por etapa); RNF07 da ATVI ("eventos em memória substituíveis por fila") pode citar a ATVIV.                                                                                                                                                       |
| `## Desempenho`                                        | tabela histórica                                                                          | Deixar claro que os números são das atividades anteriores; só acrescentar linha da ATVIV se for medida de novo (opcional).                                                                                                                                                                                                                                    |
| `## Documentos`                                        | tabela                                                                                    | Linhas para `docs/atv4.pdf` e `docs/diagrama-4.png` (e este plano, se o aluno quiser).                                                                                                                                                                                                                                                                       |
| `<details>` 🎬 Cena pós-créditos                        | bloco de claquete, lista Elenco/Roteiro/Efeitos/Aviso/Agradecimentos, "Psiu"              | `TOMADA ... ATVIV`; elenco e roteiro com fatos reais da ATVIV (9 containers, filas); contagem de testes real; "Psiu" aponta para `docker compose logs cinebridge-api`.                                                                                                                                                                                       |
| `<details>` 🎞️ Erros de gravação                        | formato "Tomada N"                                                                        | Trocar por "durante as filmagens da ATVIV" e **só incidentes que realmente aconteceram** durante a execução (registrar em T16; exemplos possíveis se acontecerem: `curl` ausente no alpine, volume do PG18 recusado pelo PG15, fila declarada com opções diferentes).                                                                                       |

---

## 8. Ordem de execução e ondas

| Onda | Tarefas                              | Observação                                                                                  |
| ---- | ------------------------------------ | ------------------------------------------------------------------------------------------- |
| 0    | T00                                  | aluno responde D1–D5 (e o que mais quiser)                                                   |
| 1    | T01                                  | sozinha: muda a estrutura                                                                   |
| 1b   | T17                                  | só se D1-A                                                                                  |
| 2    | T02 ∥ T12                            | pastas novas × raiz                                                                         |
| 3    | T03 ∥ T04 ∥ T11 (serviços novos)     | `infrastructure/mensageria` × `contratos` × Dockerfiles; T03 é o caminho crítico            |
| 4    | T05 ∥ T06 ∥ T07 ∥ T08 ∥ T13          | uma pasta de serviço por executor; T08 é o único no api                                     |
| 5    | T09 → T10, depois T11 (api)          | api em sequência: mesmos arquivos (`container.ts`, `config.ts`)                              |
| 6    | T16 (primeira passada) ∥ T14         | primeira subida completa da stack; corrigir o que aparecer                                  |
| 7    | T15                                  | README com os números da T16                                                                |
| 8    | T16 (passada final)                  | checklist da seção 9 com o README pronto                                                     |

Caminho crítico: T01 → T02 → T03 → T08 → T09 → T10 → T16 → T15.

---

## 9. Checklist final de verificação

| Req.        | Como verificar                                                                                                                         | OK |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------- | -- |
| R1, R21     | `docker compose ps` com 9 `healthy`; `docker network inspect cinebridge-net` lista os 9; `Driver: bridge`                             | ☐  |
| R2, RI2     | `npm test`, `npm run coverage` (≥ 80%) e `npm run demo` no api; rotas do README respondem                                              | ☐  |
| R3, R27     | log do profissionais com a consulta e a resposta; `GET :3001/profissionais?papel=DIRETOR`                                              | ☐  |
| R4, R28     | `GET :3002/projetos/{id}` com status e métricas; publicações em `eventos-projetos` na UI                                               | ☐  |
| R5, R29     | `GET :3003/notificacoes?projetoId={id}` com `EMAIL` e `INTERNA`; log "E-mail enviado"; convite aceito gera "Convite aceito para ..."  | ☐  |
| R6, R19     | serviço `cinebridge-mq` com `rabbitmq:3-management-alpine`                                                                             | ☐  |
| R7, R23     | durante uma consulta, fila `consulta-profissionais.resposta.<uuid>` aparece e some; `correlationId` nos logs dos dois lados             | ☐  |
| R8, R41     | caminhos de mensagem = seção 3.4 (nenhum outro)                                                                                        | ☐  |
| R9, R40     | 4 bancos; `\dt` em cada um mostra só as tabelas do serviço; `recomendacoes-db` sem `profissional`                                     | ☐  |
| R10, R39    | portas do host conforme diagrama; bancos em `127.0.0.1` [D7]                                                                          | ☐  |
| R11, R38    | README com Windows 10+ e Ubuntu 24.04.3+, `docker --version`, `docker-compose --version`; stack testada nos dois                      | ☐  |
| R12–R14, R16| 4 Dockerfiles: `FROM node:<D1>-alpine`, `WORKDIR /usr/src/app`, `COPY package.json package-lock.json ./`, `RUN npm install`, `COPY . .`, `EXPOSE`, `CMD ["node", "dist/main.js"]` | ☐  |
| R15         | `env_file` em cada serviço com `DB_*` e `RABBITMQ_*`                                                                                   | ☐  |
| R17, R18, R20 | compose na raiz; `postgres:15-alpine`; `ports`, volumes dos bancos, senhas e credenciais definidas                                   | ☐  |
| R22         | procurar `fetch(` e `http://` em `servicos/*/src`: nenhuma chamada de um serviço para outro                                            | ☐  |
| R24, R25    | `amqplib` nos 4 `package.json`; `RABBITMQ_HOST=cinebridge-mq` nos 4 `.env.docker`                                                     | ☐  |
| R26         | UI: filas com "D" (durable); código com `ConfirmChannel` + `waitForConfirms` e `ack` manual; teste de falha: mensagens esperam e são consumidas depois | ☐  |
| R30         | consumidores como `Sujeito` com observadores (código + testes)                                                                         | ☐  |
| R31         | `/health` 200 nos 4; parar `cinebridge-mq` → 503 nos 4; subir → volta a 200                                                          | ☐  |
| R32, R33    | `docker inspect --format '{{json .State.Health}}' <container>` em cada um; `curl -f` e `pg_isready` no compose                        | ☐  |
| R34, R35    | `docker compose up -d` (e `docker-compose up -d`) num clone limpo; `logs -f` com as mensagens de conexão                              | ☐  |
| R36         | `node scripts/verificar-stack.mjs` passa                                                                                               | ☐  |
| R37         | `http://localhost:15672` com `guest/guest`; filas, taxas e consumidores visíveis                                                       | ☐  |
| RA1         | README com as mesmas seções na mesma ordem + seção ATVIV e subseção de requisitos; Prettier sem diferenças; números conferidos         | ☐  |

---

## 10. Riscos e pegadinhas que podem custar nota

1. **Node 18 × dependências** [D1]: com `node:18-alpine`, `npm install` só avisa (`EBADENGINE`), mas
   o build/execução quebra (Fastify 5, TypeORM 1, pino 10, `process.loadEnvFile`). Não trocar a
   imagem sem a T17.
2. **`curl` não existe no `node:*-alpine`**: sem `apk add curl`, o health check falha para sempre e
   o `depends_on: service_healthy` trava a subida.
3. **PostgreSQL 18 → 15**: o volume vai em `/var/lib/postgresql/data` (no 18 era
   `/var/lib/postgresql`); o volume antigo `cinebridge-pgdata` é do 18 e o 15 recusa os arquivos;
   `tests/integration/saude.test.ts` exige "≥ 18".
4. **Dentro da rede todo banco é 5432.** 5432–5435 são portas do host. Configurar `DB_PORT=5433` num
   container é erro clássico.
5. **`internal: true`** na rede impede o acesso pelas portas publicadas (UI do RabbitMQ e API
   inacessíveis do host).
6. **Nome da rede com prefixo**: sem `name: cinebridge-net`, o Compose cria `<pasta>_cinebridge-net`.
7. **Opções de fila divergentes** entre quem publica e quem consome → `PRECONDITION_FAILED` (406)
   e canal fechado. Usar as constantes de `src/contratos/mensageria.ts` em todo lugar.
8. **Publicar em fila não declarada** pela exchange padrão descarta a mensagem sem erro: sempre
   `assertQueue` antes.
9. **Declarar a fila de retorno exclusiva a partir do profissionais** dá `RESOURCE_LOCKED`; só o api
   declara e consome, na mesma conexão.
10. **Filas de retorno esquecidas** acumulam na UI: apagar no `finally` (resposta ou timeout).
11. **RabbitMQ "started" ≠ pronto**: usar health check e, no código, novas tentativas de conexão.
12. **Dados do RabbitMQ** dependem do nome do nó: com volume, fixar `hostname: cinebridge-mq`.
13. **`guest/guest`**: se `RABBITMQ_DEFAULT_USER` mudar, o usuário `guest` deixa de existir e o login
    pedido pelo PDF falha. A imagem oficial libera o `guest` fora do localhost.
14. **`.env` ignorado pelo Git**: `env_file` apontando para `.env` quebra num clone limpo
    ("env file not found"). Por isso `.env.docker` versionado [D8].
15. **`pg_isready` sem `-h`** responde "pronto" durante o init (o servidor temporário só escuta no
    socket) e o serviço conecta cedo demais.
16. **`start_period` curto** no profissionais: o seed de 10 mil leva dezenas de segundos; o container
    vira `unhealthy` e o api não sobe (`dependency failed to start`).
17. **Portas ocupadas no host**: PostgreSQL local na 5432 (comum no Windows), a stack da ATVIII na
    3000/5434, servidores de desenvolvimento na 3000. As portas de host do compose aceitam variáveis.
18. **`/health` 200 com dependência fora** (comportamento atual do api) contraria o PDF: tem de ser
    503.
19. **Hífen perdido ao copiar do PDF**: `cinebridgenotificacoes`, `consultaprofissionais`.
20. **Comentários no código** reprovam o lint (`cinebridge/sem-comentarios`).
21. **Imports ESM sem `.js`** compilam mas quebram em execução.
22. **`@types/amqplib`**: o tipo da conexão mudou de nome (`Connection` → `ChannelModel`) entre
    versões.
23. **Entrega pelo menos uma vez**: sem idempotência, a reentrega duplica projetos, eventos e
    e-mails (seções 3.7 e 3.8).
24. **Cache quente** [D5-A]: um `POST` isolado pode não publicar consulta nova; a demonstração deve
    mostrar a consulta na subida (log do profissionais) ou esperar o TTL.
25. **Resposta grande do `listar-ativos`** (dezenas de MB com 10 mil perfis): cabe no limite do
    RabbitMQ 3.x (128 MiB), mas se der problema reduzir `SEED_PROFISSIONAIS` [D16].
26. **Regressão nas ATVI–ATVIII**: não apagar `NotificadorEmail`, `NotificadorInterno`,
    `PublicadorIntegracao`, o compositor nem o gerador do api (demo e testes usam).
27. **`docker-compose` v1** (o pacote `docker-compose` do apt no Ubuntu 24.04 é a 1.29) não aceita
    `name:` no topo nem `--wait`; o README deve recomendar o plugin `docker compose` [D14].
28. **PowerShell**: `curl` é apelido de `Invoke-WebRequest`; usar `curl.exe`.
29. **Fim de linha do `.sh` de init**: precisa ser LF; o `.gitattributes` já força, não remover.
30. **README com números inventados** (testes, cobertura, tempos): conferir tudo em T16.
31. **Edição simultânea** dos mesmos arquivos por executores diferentes (não há branches): respeitar
    as ondas da seção 8.
32. **Commits**: nenhum executor commita; o aluno decide o que e como versionar.

---

## Apêndice A — Competências por papel para o seed do profissionais

União de `PERFIS_BASE` (`src/application/strategies/catalogo-perfis.ts`) com os ajustes das quatro
famílias (`src/application/familias/*/recomendador-*.ts`), na ordem em que o gerador atual as monta:

| Papel                | Competências                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `DIRETOR`            | `direcao-de-atores`, `decupagem`, `lideranca`, `roteiro`, `entrevista`, `pesquisa`, `animacao` |
| `DIRETOR_FOTOGRAFIA` | `fotografia`, `iluminacao`, `operacao-de-camera`, `color-grading`                              |
| `SONOPLASTA`         | `captacao-de-som`, `mixagem`, `desenho-de-som`, `trilha-sonora`                                |
| `EDITOR`             | `montagem`, `edicao-nao-linear`, `ritmo-narrativo`, `color-grading`                            |
| `ROTEIRISTA`         | `roteiro`, `dramaturgia`, `dialogos`, `pesquisa`                                               |
| `EFEITOS_VISUAIS`    | `composicao-digital`, `rastreamento`, `modelagem-3d`, `animacao`                               |

`TODAS_COMPETENCIAS` = união das listas acima, sem repetição. Papéis: `DIRETOR`,
`DIRETOR_FOTOGRAFIA`, `SONOPLASTA`, `EDITOR`, `ROTEIRISTA`, `EFEITOS_VISUAIS`. Tipos de captação:
`DOCUMENTARIO`, `FICCAO`, `ANIMACAO`, `PUBLICITARIO`. A agenda do seed vai de 2026-09-01 a 2027-12-31,
então os projetos de teste precisam de datas dentro desse intervalo (o corpo **A** usa 2027).

## Apêndice B — Arquivos do api que servem de modelo

| Para                                    | Copiar / seguir                                                                        |
| --------------------------------------- | -------------------------------------------------------------------------------------- |
| Configuração validada                   | `src/config/config.ts`                                                                 |
| Logger                                  | `src/infrastructure/logging/opcoes-logger.ts`                                          |
| Saúde                                   | `src/application/use-cases/consultar-saude.ts`, `src/application/ports/verificador-dependencia.ts`, `src/infrastructure/database/verificador-banco.ts` |
| Consulta e formato dos profissionais    | `src/infrastructure/repositories/repositorio-profissionais-typeorm.ts` (`SELECIONAR_PROFISSIONAIS`), `src/infrastructure/database/mapeadores.ts` (`ProfissionalCompletoRow`, `paraProfissional`, `deProfissional`) |
| DDL do cadastro                         | `src/infrastructure/database/migrations/1790540000000-criar-esquema-inicial.ts`, linhas 4–64 |
| Gerador do seed                         | `src/infrastructure/database/seeds/gerador-cadastro.ts`                                |
| Textos das notificações                 | `src/application/observers/compositor-notificacoes.ts`                                 |
| Eventos de domínio e seus dados         | `src/domain/eventos/evento-recomendacao.ts`                                            |
| Observer (interfaces)                   | `src/application/ports/observador.ts`, `src/infrastructure/messaging/barramento-eventos-memoria.ts` |
| Disjuntor e tempo limite                | `src/infrastructure/resiliencia/disjuntor.ts`                                          |
| Rotas Fastify + TypeBox                 | `src/app.ts`, `src/api/routes/saude.routes.ts`                                         |

(Caminhos relativos a `servicos/cinebridge-api/` depois da T01.)
