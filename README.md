# FundRaiseo CRM V2 (CTO Handoff Package)

Clean, production-ready codebase for FundRaiseo Lead Management CRM V2 (`2.0.0-stage7.14`).
**Contains zero real lead data, zero secrets, and zero private git history.**

## Folder Map

| Folder | What it contains |
| --- | --- |
| `frontend/` | React 19 + TypeScript + Vite UI (`src/`, `public/`, `index.html`) |
| `backend/` | Node.js 22 + Fastify 5 API, auth/2FA, webhooks, and 20s background jobs |
| `shared/` | Domain rules, constants, types, and Zod schemas shared by frontend & backend |
| `database/` | Ordered PostgreSQL migrations (`001_start.sql` – `010_parity_core.sql`) |
| `tests/` | Automated Vitest suite (149 tests) + Playwright walkthroughs |
| `scripts/` | Utilities (e.g. `export_excel.py` for offline multi-tab `.xlsx` bookkeeping backup) |
| `deploy/` | `Dockerfile`, `docker-compose.yml`, `.env.example`, `DEPLOYMENT_GUIDE.md`, `BOOKKEEPING_SHEET.md` |
| `docs/` | Architecture, security standard, backup plan, DB plan, design rules, platform API requests |

## Local Commands

```bash
npm install
node build.mjs                                # Builds frontend -> ready/screens, backend -> ready/server.mjs
node ready/server.mjs                         # Runs local practice app (http://localhost:4170, invented data)
```

For checks:
```bash
./node_modules/.bin/tsc --noEmit              # TypeScript check
./node_modules/.bin/vitest run                # Full test suite (149 tests)
```

## Production Deployment
See **`deploy/DEPLOYMENT_GUIDE.md`** for Docker Compose setup, required secrets, PostgreSQL restore instructions, webhook URLs, and backup schedule.
