FROM node:22-bookworm-slim
# LibreOffice makes the PDFs, poppler draws previews, the fonts stand in for Arial, Times and Calibri.
RUN apt-get update && apt-get install -y --no-install-recommends \
      libreoffice-writer-nogui poppler-utils fonts-liberation fonts-crosextra-carlito ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && chown -R node:node .next
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["npm", "start"]
