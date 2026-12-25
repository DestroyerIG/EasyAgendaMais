# Imagem do site: a do serviço `frontend` no EasyPanel (produção) e a do docker-compose.yml
# (ambiente local). As NEXT_PUBLIC_* e o BACKEND_ORIGIN entram como build args. Ver DEPLOY.md.
FROM node:24-alpine AS base

# O next.config.js usa a pasta pai como outputFileTracingRoot. Com o app em
# /app/frontend, o standalone sai em .next/standalone/frontend/server.js.
WORKDIR /app/frontend

FROM base AS build
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_GOOGLE_LOGIN_ATIVO
ARG NEXT_PUBLIC_PLANO_ANUAL_ATIVO
ARG NEXT_PUBLIC_WHATSAPP_CONTACT_URL
ARG NEXT_PUBLIC_SUPPORT_WHATSAPP
ARG NEXT_PUBLIC_META_PIXEL_ID
ARG BACKEND_ORIGIN
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    NEXT_PUBLIC_GOOGLE_LOGIN_ATIVO=$NEXT_PUBLIC_GOOGLE_LOGIN_ATIVO \
    NEXT_PUBLIC_PLANO_ANUAL_ATIVO=$NEXT_PUBLIC_PLANO_ANUAL_ATIVO \
    NEXT_PUBLIC_WHATSAPP_CONTACT_URL=$NEXT_PUBLIC_WHATSAPP_CONTACT_URL \
    NEXT_PUBLIC_SUPPORT_WHATSAPP=$NEXT_PUBLIC_SUPPORT_WHATSAPP \
    NEXT_PUBLIC_META_PIXEL_ID=$NEXT_PUBLIC_META_PIXEL_ID \
    BACKEND_ORIGIN=$BACKEND_ORIGIN
COPY package.json package-lock.json* ./
# Pacotes guardados no projeto (SheetJS oficial, que não está na loja do npm).
COPY vendor ./vendor
RUN npm ci
COPY . .
RUN npm run build

# Production image
FROM node:24-alpine AS runner

# O upgrade traz as correções de segurança do Alpine publicadas depois da imagem base.
# O site sobe direto pelo node: sem o npm e o yarn, saem da imagem dezenas de pacotes que ele não usa.
RUN apk upgrade --no-cache && \
    rm -rf /usr/local/lib/node_modules /opt/yarn-* \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /usr/local/bin/yarn /usr/local/bin/yarnpkg

WORKDIR /app
ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=build --chown=nextjs:nodejs /app/frontend/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/frontend/.next/static ./frontend/.next/static
COPY --from=build --chown=nextjs:nodejs /app/frontend/public ./frontend/public

USER nextjs

EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Commit desta imagem, informado pelo EasyPanel na montagem: a rota de saúde o devolve, e o deploy confere.
ARG GIT_SHA
ENV GIT_SHA=$GIT_SHA

CMD ["node", "frontend/server.js"]
