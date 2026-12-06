# Dev image: runs the Vite dev server with hot reload.
FROM node:24-alpine
WORKDIR /app/client
COPY package.json package-lock.json ./
RUN npm ci
COPY . ./
CMD ["npm", "run", "dev"]
