# MythEngine on a VPS

This stack runs the app and PostgreSQL with Docker Compose. The app listens only on `127.0.0.1:3300`. Point `tailscale serve` at that address, for example on HTTPS port 10443.

The Grok-hosted copy does not use this stack. It keeps browser storage.

## Start

From the repository root, after copying the source onto the VPS:

```bash
cd deploy/vps
cp .env.example .env
```

Edit `.env` and set a real `POSTGRES_PASSWORD`. Put the same password in `DATABASE_URL`. Optional narrator keys can stay blank.

```bash
docker compose -p mythengine up -d --build
```

The project name `mythengine` keeps this stack apart from other Compose projects. On startup the app creates its tables if they are missing.

## Update

Replace the source, then rebuild:

```bash
cd deploy/vps
docker compose -p mythengine up -d --build
```

The named volume keeps the database across updates.

## Back up

```bash
cd deploy/vps
docker compose -p mythengine exec -T db pg_dump -U mythengine mythengine > mythengine-backup.sql
```

## Logs

```bash
cd deploy/vps
docker compose -p mythengine logs -f
```

App logs only:

```bash
docker compose -p mythengine logs -f app
```
