# LibreOffice makes the PDFs, poppler draws previews, the fonts stand in for Arial, Times and Calibri.
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      libreoffice-writer-nogui poppler-utils fonts-liberation fonts-crosextra-carlito \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY convert.ts server.ts ./
CMD ["node", "server.ts"]
