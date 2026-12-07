# Imagem do cinebridge-governanca (porta 3004). Multi-stage: o estagio "build" compila o TypeScript com as
# devDependencies; o estagio final leva so dist/ e as dependencias de producao.
FROM node:22-alpine AS build
WORKDIR /usr/src/app
COPY package.json package-lock.json ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /usr/src/app
# curl: usado pelo healthcheck do docker-compose (curl -f http://localhost:3004/health)
RUN apk add --no-cache curl
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /usr/src/app/dist ./dist
EXPOSE 3004
# Sem "USER node": a governanca roda como root porque usa o socket do Docker
# (/var/run/docker.sock, de dono root) para ler estatisticas dos containers e criar/remover replicas
# (acao 3), e grava estado e auditoria no volume /dados.
CMD ["node", "dist/main.js"]
