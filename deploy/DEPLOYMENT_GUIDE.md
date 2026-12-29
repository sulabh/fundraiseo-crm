# Deployment Guide (CTO Reference)

## Architecture
- **Frontend (`frontend/`):** React 19 + TypeScript + Vite → built to `ready/screens/`
- **Backend (`backend/`):** Node.js 22 + Fastify 5 + PostgreSQL → bundled to `ready/server.mjs`
- **Shared (`shared/`):** Types, domain rules, and Zod validation schemas shared by frontend & backend
- **Database (`database/`):** Ordered PostgreSQL migrations (`001_start.sql` through `010_parity_core.sql`), applied automatically on startup

> **Critical:** Run **1 instance only** of the app container. Background jobs (`backend/jobs.ts`: LinkedIn/Meta/Platform syncs, queued Brevo emails, Google Sheet copy, Meet links, reminders, nightly Data health) run inside the Node.js process on a 20-second loop.

## Quick Start with Docker Compose
1. Copy `deploy/.env.example` to `deploy/.env` and fill in values (generate `APP_KEY` via `openssl rand -base64 32`).
2. Set `POSTGRES_PASSWORD` in `deploy/.env`.
3. Set `BREVO_KEY` + `MAIL_FROM` **before first boot** so `FIRST_ADMINS` (minimum 2 Admins) receive their door links.
4. From `deploy/`:
   ```bash
   docker compose up -d --build
   ```
5. Put a reverse proxy (Nginx / Caddy / Cloudflare Tunnel) in front of `127.0.0.1:4180` for HTTPS and set `PROXY_HOPS=1`.
6. Verify `GET https://<domain>/api/hello` returns `{ "build": "2.0.0-stage7.14", "practice": false }`.

## Restoring a Real PostgreSQL Dump
Once you receive the private `.dump` file (transferred securely outside Git):
```bash
pg_restore --no-owner --clean --if-exists -d "$DATABASE_URL" fundraiseo_crm_real_YYYY-MM-DD.dump
```
On the next server boot, any pending migrations in `database/` apply automatically.

## External Webhook & OAuth URLs
Replace `<domain>` with your HTTPS domain (e.g. `crm.fundraiseo.com`):

| Service | Endpoint |
| --- | --- |
| Health check | `GET https://<domain>/api/hello` |
| Brevo webhook | `POST https://<domain>/hooks/brevo` (Bearer `<BREVO_HOOK_WORD>`) |
| Meta webhook | `GET/POST https://<domain>/hooks/meta` (verify token `<META_VERIFY_WORD>`) |
| Website form webhook | `POST https://<domain>/hooks/website` (HMAC signed) |
| Google Sign-In redirect | `https://<domain>/connect/google` |
| LinkedIn OAuth redirect | `https://<domain>/connect/linkedin` |

## Daily Backups
- Schedule `pg_dump -Fc` nightly to encrypted off-site storage (keep 30 daily + 12 monthly).
- Optionally run `scripts/export_excel.py` for an offline Excel bookkeeping copy (never contains passwords, 2FA keys, or session tokens).
- Enable the online Google Sheet mirror by following `deploy/BOOKKEEPING_SHEET.md`.
