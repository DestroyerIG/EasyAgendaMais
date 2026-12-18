# Imagem do backend: a do serviço `backend` no EasyPanel (produção) e a do docker-compose.yml
# (ambiente local). Ver DEPLOY.md.

# Estágio 1: Build
FROM node:24-alpine AS builder

# Prisma Client requer openssl no Alpine
RUN apk add --no-cache openssl

WORKDIR /app

# Copia arquivos de configuração e a pasta prisma primeiro (para o postinstall funcionar)
COPY package.json package-lock.json* ./
COPY prisma ./prisma/

# Instala todas as dependências (devDependencies necessárias para build).
# O postinstall roda o prisma generate. O serviço `migrate` do compose usa este
# estágio porque precisa do CLI do Prisma.
RUN npm ci

# Copia o restante do código fonte
COPY . .

# Realiza o build do projeto (TypeScript -> dist)
RUN npm run build

# Tira as devDependencies, mantendo o Prisma Client já gerado em node_modules/.prisma
RUN npm prune --omit=dev && npm cache clean --force

# Estágio 2: Produção
FROM node:24-alpine AS runner

# Prisma Client requer openssl no Alpine. O cliente do Postgres (pg_dump, psql) roda a
# migração do Supabase para a VPS pelo console do contêiner (prisma/migracao/).
# O upgrade traz as correções de segurança do Alpine publicadas depois da imagem base.
RUN apk upgrade --no-cache && apk add --no-cache openssl postgresql17-client

WORKDIR /app

ENV NODE_ENV=production

# Copia apenas o necessário para rodar. Não reinstala: o postinstall (prisma
# generate) falharia sem o CLI do Prisma, que é devDependency.
COPY package.json ./
COPY prisma ./prisma/
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist

# Configuração de segurança (usuário não-root)
RUN addgroup --system --gid 1001 appgroup && \
    adduser --system --uid 1001 appuser

# Fotos (UPLOAD_DIR). A pasta já nasce do appuser: um volume novo montado aqui herda o dono,
# e o backend consegue gravar sem rodar como root. O volume é montado no EasyPanel (Mounts),
# nunca anônimo: um volume anônimo pode ser trocado num novo deploy e levar as fotos junto.
ENV UPLOAD_DIR=/data/uploads
RUN mkdir -p /data/uploads && chown -R appuser:appgroup /data/uploads

USER appuser

EXPOSE 5000

# Commit desta imagem, informado pelo EasyPanel na montagem: a rota de saúde o devolve, e o deploy confere.
ARG GIT_SHA
ENV GIT_SHA=$GIT_SHA

# Só sobe o servidor. As migrações rodam antes, no serviço `migrate` do compose.
CMD ["npm", "start"]
