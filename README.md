# Bastion Bank

A fictional online bank for a cyber security course. Never enter real credentials.

## Run it

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/).

```bash
cp .env.example .env
docker compose up
```

- Client: http://localhost:5173
- API: http://localhost:3000/api/health should answer `{"data":{"status":"ok"}}`
- Database: `localhost:5432`, user, password and name from `.env`

On start, the server runs every new file in `db/migrations/` and then `db/seeds/`, in number order. Each file runs once.

Start over with an empty database (after changing a seed, for example):

```bash
docker compose down -v
docker compose up
```

After adding a library, rebuild the images: `docker compose up --build`.

## Lint and format

From the repo root, once: `npm install`. Then `npm run lint` and `npm run format`. See CONTRIBUTING.md.

Specs are in `specs/`, rules for AI agents in AGENTS.md.
