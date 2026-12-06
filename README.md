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

## Support tickets API

With the CMP-18 migrations applied, authenticated callers can list and create
tickets at `/api/tickets`, read a thread at `/api/tickets/:id`, and post a reply
at `/api/tickets/:id/messages`. Lists show the caller's own tickets. Admins can
read and reply to any ticket and their messages are marked as staff replies.

Run `npm test` from `server/` with `DATABASE_URL` set to a local test database.
The Tickets API tests create and clean up their own database schema.
