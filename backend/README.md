# PillPal backend (REST API)

Node.js + Express 5 REST API for the PillPal mobile app (Flutter) and the future reviewer / partner / admin web portals.
It implements the rules in `PillPal_SRS.docx` (OTP login, listings with review, requests with a 48 h window, QR handover,
admin parameters, audit log).

> **Status:** Integrated PillPal REST API with PostgreSQL repository (`src/db/pg-repo.js`), versioned migrations (`src/db/migrations/`, `5/5`, 19 tables), GoF patterns (`src/patterns/` — Singleton, Abstraction-Occurrence, Observer), S3-compatible object storage (`src/files.js`), configurable SMS/Push/Email provider adapters (`src/sms.js`, `src/push.js`, `src/email.js`), OpenAPI/Postman specs (`docs/openapi.json`, `docs/postman/`), and Docker configs (`Dockerfile`, `docker-compose.yml`). Verified against **live PostgreSQL 16.16** (`npm run test:pg`) as well as Node.js (`npm test`).
> In local development without `DATABASE_URL`, the server defaults to `memory-repo.js`; in `NODE_ENV=production`, `DATABASE_URL` is strictly required. See [`docs/DATABASE_HANDOFF.md`](docs/DATABASE_HANDOFF.md).

## Read these, in this order

Short on time? Start with [`HANDOFF_CHECKLIST.md`](HANDOFF_CHECKLIST.md): a one-page to-do list for taking this to production.

| # | File | When you need it |
|---|---|---|
| 1 | **this README** | Install, run, test, project map |
| 2 | [`docs/API_REFERENCE.md`](docs/API_REFERENCE.md) | Every endpoint, request, response, error code |
| 3 | [`docs/DATABASE_HANDOFF.md`](docs/DATABASE_HANDOFF.md) | PostgreSQL setup, migrations, and repository details |
| 4 | [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Putting it on a server, env vars, security checklist |
| 5 | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How the code is organised, business rules, how to add a feature |
| 6 | [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md) | Common errors and fixes |
| - | [`src/db/repository.md`](src/db/repository.md) | The storage interface both `memory-repo.js` and `pg-repo.js` implement |
| - | [`src/db/schema.sql`](src/db/schema.sql) | PostgreSQL schema (19 tables) |
| - | [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md) | Reconciled client API contract |

## Quick start (5 minutes)

**Requirements:** Node.js **20.12 or newer** (check with `node -v`). No database, Docker or other service is needed.

```bash
cd backend
npm install
npm run dev          # http://localhost:3000  (restarts on file changes)
```

Check it is alive: open <http://localhost:3000/health>. You should see `{"status":"ok","repo":"memory"}`.

Windows PowerShell blocks `npm.ps1` on some machines. If `npm` says "running scripts is disabled", use `npm.cmd install`, `npm.cmd run dev`, etc.

### Demo accounts (development only)

The server seeds demo data on start. Every account has password **`Password1`**. The OTP is always **`123456`**.

| Role | Mobile | What it is for |
|---|---|---|
| Member (donor + seeker) | `01000000000` | The Flutter app login. Has listings, requests and notifications ready |
| Reviewer | `01111111111` | Approves / rejects / requests info on listings (`/reviews/*`) |
| Partner staff (El Ezaby, `p1`) | `01222222222` | Receives / inspects / verifies identity & Rx / releases medicine (`/handovers/*`) |
| Auditor | `01333333333` | Read-only audit log and review history |
| Admin | `01555555555` | Users, partners, license verification, catalog/categories/governorates, reports, parameters, audit (`/admin/*`) |

### Try it in 60 seconds (PowerShell)

```powershell
$b = 'http://localhost:3000/api/v1'
$login = Invoke-RestMethod "$b/auth/login" -Method Post -ContentType 'application/json' `
  -Body '{"identifier":"01000000000","password":"Password1"}'
$h = @{ Authorization = "Bearer $($login.accessToken)" }
Invoke-RestMethod "$b/listings/search?q=panadol" -Headers $h      # search
Invoke-RestMethod "$b/requests?role=seeker" -Headers $h           # my requests (has a collection code)
Invoke-RestMethod "$b/notifications" -Headers $h
```

curl (macOS / Linux / Git Bash):

```bash
TOKEN=$(curl -s localhost:3000/api/v1/auth/login -H 'Content-Type: application/json' \
  -d '{"identifier":"01000000000","password":"Password1"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).accessToken')
curl -s localhost:3000/api/v1/listings/search -H "Authorization: Bearer $TOKEN"
```

### Run against the Flutter app

```powershell
# terminal 1 (backend)
$env:PUBLIC_BASE_URL = 'http://localhost:3000'; npm run dev
# terminal 2 (app)
cd ../pillpal; flutter run -d chrome --dart-define=API_URL=http://localhost:3000
```

Android emulator uses `10.0.2.2` instead of `localhost` (set both `API_URL` and `PUBLIC_BASE_URL` to `http://10.0.2.2:3000`).
A real phone needs your PC's LAN IP. `PUBLIC_BASE_URL` must be an address the **phone** can open, or listing photos will not load.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start with auto-restart (development) |
| `npm start` | Start normally (use this in production) |
| `npm test` | 108 tests (`memory-repo` + `pg-mem` + mock providers) via cross-platform `scripts/run-tests.js`. Real HTTP, no external services |
| `npm run test:pg` | 113 tests including live PostgreSQL persistence, concurrency & migration upgrade against `TEST_DATABASE_URL` (safety-checked) |
| `npm run db:migrate` | Applies pending versioned SQL migrations (`src/db/migrations/`) to `DATABASE_URL` |
| `npm run db:status` | Reports applied / pending / checksum status of migrations on `DATABASE_URL` |
| `npm run db:check` | Validates `src/db/schema.sql` and `src/db/migrations/*.sql` in `pg-mem` |
| `npm run db:reference -- reference-data.sql` | Writes SQL `INSERT`s for governorates, partners, catalogue and restricted terms (UTF-8 file) |
| `npm run hash -- "Pass1234"` | Prints a bcrypt hash, used to create staff accounts directly in the database |

## Configuration

All settings are environment variables. Copy `.env.example` to `.env` (the server loads it automatically).
**Every value has a safe development default, so `.env` is optional locally.** Real environment variables always win over `.env`.
The full table and the production rules are in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Project map

```
backend/
  src/
    server.js         Boots the app, loads .env, seeds, runs the expiry job on a timer   <- database switch is here
    app.js            All routes (thin: validate -> call a service -> JSON)
    config.js         Environment -> config. Refuses unsafe production settings
    constants.js      Roles, statuses, limits, default business parameters
    schemas.js        Request validation (zod)
    middleware.js     Auth, roles, rate limit, uploads, error handler
    errors.js         ApiError helpers (status + stable error code)
    files.js          Image processing (EXIF strip, resize) + disk & S3 storage
    sms.js            SMS gateway adapters (log default, webhook, Twilio)
    push.js email.js  Push (noop, FCM, webhook) & Email (noop, webhook) adapters
    util.js           Clock, ids, distance, fuzzy search
    services/         ALL business rules. They talk to storage only through ctx.repo
      auth.js users.js listings.js requests.js notifications.js reference.js staff.js shared.js audit.js
    db/
      repository.md   The storage interface contract
      memory-repo.js  In-memory implementation (dev, tests, demo)
      pg-repo.js      PostgreSQL implementation (`pg` Pool, `FOR UPDATE`, `AsyncLocalStorage`)
      migrator.js     Versioned migration runner (`schema_migrations` tracking)
      migrations/     `001_initial_schema.sql` .. `005_integrated_features.sql`
      schema.sql      Baseline PostgreSQL schema (19 tables)
      test-safety.js  Safeguard ensuring `TEST_DATABASE_URL` never targets production
      seed.js seed-data.js   Reference + demo data
    patterns/         Singleton (`SystemConfiguration`), Abstraction-Occurrence (`MedicineCatalog`), Observer (`StatusEventBus`)
  scripts/            run-tests.js, test-pg.js, migrate.js, check-schema.js, hash-password.js, export-reference-sql.js
  test/               node:test integration, PostgreSQL & security tests
  docs/               Architecture, API, Database, Deployment guides + OpenAPI & Postman specs
  uploads/            Created at runtime (photos, prescriptions). Not committed
```

## What works today

- Register with OTP, login, refresh-token rotation, forgot / reset password, change password (with immediate `tokenVersion` session invalidation), delete account (anonymised)
- Donate: create a listing with 2-5 photos (EXIF/GPS removed), restricted-medicine block, minimum-validity check, reviewer approval with revalidation
- Search: fuzzy (typos in English and Arabic), filters, distance rounded to 0.5 km, no exact address ever returned
- Request: 3 active requests limit, prescription for Rx medicines (private), 48 h donor window, accept / decline / cancel, `FOR UPDATE` stock reservation
- Handover: signed QR (`QR_HMAC_SECRET`) + 6-character codes, single use, 7-day expiry, partner inspection, release to seeker
- Notifications (English + Arabic, mandatory safety notices), preferences, reports, device tokens
- Admin: dashboard, business parameters, restricted list, append-only audit log
- Background job: expires unanswered requests, unused codes, listings below minimum validity

## What remains outside standalone Backend scope

| Item | Where | Notes |
|---|---|---|
| Live SMS / Push / Email credentials | `src/sms.js`, `src/push.js`, `src/email.js` | Provider adapters implemented & mock-tested; configure production webhook/Twilio/FCM credentials before launch |
| Live S3 object storage credentials | `src/files.js` | `STORAGE_DRIVER=s3` adapter implemented & mock-tested; configure bucket credentials for multi-instance deployments |
| Staff web portals & Flutter app | integrated project root (`../portal`, `../mobile`) | Included in `PILLPAL_COMPLETE_PROJECT_FINAL.zip`; excluded from standalone `PILLPAL_BACKEND_FINAL.zip` |
| Qualified medical/legal policy sign-off | `admin/params` & SRS | Minimum validity days, restricted list, and licensed partner onboarding remain configurable |
| Redis rate limiter (only if multi-instance) | `middleware.js` | Rate limiter is per-process today; `otp_challenges` and `token_version` are already DB-backed |

## Security summary

| Topic | What happens |
|---|---|
| Passwords | bcryptjs (`$2b$` bcrypt algorithm), 8+ chars with a letter and a digit. Login errors are generic (no account probing) |
| Tokens | 15 min access JWT carrying `tv` (`token_version`). Refresh tokens are random, stored **hashed**, **rotated on every use** under `FOR UPDATE`; password change/reset immediately invalidates **both** old access and refresh tokens |
| Roles & Demo | Role/status/`token_version` read from DB on every request; production rejects `ENABLE_DEMO=true`, `DEMO_OTP`, `SEED_DEMO=true`, and weak/placeholder secrets (`change-me-*`), and never mounts `/api/v1/demo/advance` |
| OTP | 6 digits, 5 min, 3 attempts, 60 s resend, stored hashed, never logged or audited |
| Photos | Re-encoded with `sharp`: EXIF and GPS removed, max 1600 px, JPEG q80, random file names |
| Prescriptions | Private folder, never under `/files`, only the two parties can read them, each read is audited |
| Location | Only ~1 km precision stored. Search returns area + distance rounded to 0.5 km |
| Privacy | Seekers see the donor only as "Donor"; donors see seekers as "Seeker #1234". No phone/address in any response |
| QR codes | Signed with `QR_HMAC_SECRET` (falling back to `JWT_SECRET`), bound to `requestId`, single-use `FOR UPDATE` |
| Rate limit | Shared per-scope fixed windows: auth (`AUTH_RATE_LIMIT` 30/min/IP), write (`WRITE_RATE_LIMIT` 30/min), handover (`HANDOVER_RATE_LIMIT` 60/min), admin (`ADMIN_RATE_LIMIT` 120/min) |
| Errors | Always `{code, message, details?}`. No stack traces. Other people's requests return 404, not 403 |
| Headers | `helmet@8.3.1` (Node `>=20.12` compatible), explicit `CORS_ORIGINS` required in production, JSON body limit 100 kb, upload limit 5 MB per file |
