# Handoff checklist (one page)

For the teammate taking the backend from "works in memory" to "works with a real database and real users".
Details for each step are in the linked guide. Tick the boxes as you go.

## Day 1: run it and understand it (about 1 hour)

- [x] Install Node 20.12+ (`node -v`, verified on `v20.12.0` and `v22.18.0`). On Windows PowerShell use `npm.cmd` if `npm` is blocked
- [x] `cd backend`, `npm install` / `npm ci`, `npm test` -> **108 pass, 0 fail**
- [x] `npm run db:check` -> `schema.sql` (19 tables) and `migrations/` (5/5) OK
- [ ] `npm run dev`, open <http://localhost:3000/health> -> `{"status":"ok","repo":"memory"}`
- [ ] Log in with the demo account from the README and call 2-3 endpoints (PowerShell or curl examples are in the README)
- [ ] Skim `docs/ARCHITECTURE.md` sections 1-3, and `src/db/repository.md`

## Week 1: the database (the main task)

Guide: [`docs/DATABASE_HANDOFF.md`](docs/DATABASE_HANDOFF.md)

- [x] `pg` installed and `src/db/pg-repo.js` + `src/db/migrations/` implemented
- [x] PostgreSQL 14+/16 running (verified on PostgreSQL 16.16), `npm run db:migrate`, reference data applied (`npm run db:reference -- reference-data.sql`)
- [x] `TEST_DATABASE_URL=postgres://.../pillpal_test npm run test:pg` -> **113 / 113** on live PostgreSQL 16.16
- [x] `DATABASE_URL=... npm start` -> `/health` and `/ready` say `"repo":"postgres"`, data survives Backend & PostgreSQL server restarts
- [x] Concurrency check: competing reservations, accept/cancel race, inspection, single-use QR, concurrent OTP & refresh rotation verified on real PostgreSQL
- [ ] Real partners loaded. First `ADMIN`, `REVIEWER`, `PARTNER_STAFF` accounts created (guide, section 9)

## Before real users

Guide: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)

- [ ] **Real SMS provider** (`SMS_PROVIDER=webhook` or `twilio` in `src/sms.js`) configured with production credentials
- [ ] `NODE_ENV=production`, strong `JWT_SECRET` + `QR_HMAC_SECRET`, explicit `CORS_ORIGINS`, `DATABASE_URL`, no `DEMO_OTP`, demo/seed flags off
- [ ] HTTPS reverse proxy, `PUBLIC_BASE_URL`, `TRUST_PROXY`
- [ ] Persistent storage (`STORAGE_DRIVER=s3` for multi-instance, or persistent disk volume + backups)
- [ ] Health checks monitored (`/live`, `/ready`, `/health`)
- [ ] Flutter app built with `--dart-define=API_URL=https://...` and `--dart-define=SHOW_DEMO_HINT=false`

## Delivered sibling modules (in the integrated project)

- **Staff web portals**: implemented in `portal/` (`ADMIN`, `REVIEWER`, `PARTNER_STAFF`, `AUDITOR`) and browser-tested against this API
- **Admin, partner, catalog, review-history & report-resolution endpoints**: implemented and tested in `src/services/staff.js` and `src/app.js`
- **Redis rate limiter + shared storage**: add only if running multiple API instances horizontally
- **SQL search/dashboard optimization**: optional for large production datasets

## Who to ask

| Question | Look at |
|---|---|
| What does endpoint X accept and return? | [`docs/API_REFERENCE.md`](docs/API_REFERENCE.md) |
| Why does it do that? Where is rule Y? | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) section 5 |
| It does not work | [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md) |
| What does the client contract expect? | [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md) |
