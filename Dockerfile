FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
# LibreOffice makes the PDFs, poppler draws previews, the fonts stand in for Arial, Times and Calibri.
RUN apt-get update && apt-get install -y --no-install-recommends \
      libreoffice-writer-nogui poppler-utils fonts-liberation fonts-crosextra-carlito ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production LOG_FORMAT=json NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/package.json /app/tsconfig.json /app/next.config.ts ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/public ./public
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/src ./src
COPY --from=build /app/converter ./converter
COPY --from=build --chown=node:node /app/.next ./.next
USER node
EXPOSE 3000
# Started directly rather than through npm, so a stop signal reaches the program.
CMD ["node", "node_modules/next/dist/bin/next", "start"]
