# Dev image: runs the server with reload. Build context is the repo root, for db/.
FROM node:24-alpine
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci
COPY server/ ./
COPY db/ /app/db/
CMD ["sh", "-c", "npm run migrate && npm run dev"]
