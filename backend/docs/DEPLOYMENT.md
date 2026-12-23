# Deployment guide

How to run the PillPal API on a real server. Do the database first ([`DATABASE_HANDOFF.md`](DATABASE_HANDOFF.md)): **without it, every restart wipes all data.**

## 1. Environment variables

All configuration is environment variables (`src/config.js`). In development the server also reads `backend/.env`.
**Real environment variables always win over `.env`.** In production prefer real variables (systemd, Docker, your host's panel) over a file.

| Variable | Default | Production rule |
|---|---|---|
| `NODE_ENV` | `development` | **Set `production`.** Turns on the safety rules below |
| `PORT` | `3000` | Any free port (the reverse proxy forwards to it) |
| `JWT_SECRET` | dev value | **Required, 16+ characters, random.** Server refuses to start without it. See section 5 |
| `DATABASE_URL` | unset (memory in dev) | **Required in production.** `postgres://user:pass@host:5432/db`. Production refuses to start without it |
| `DB_SSL` | inferred from URL | Optional SSL override (`require`, `verify-full`, `no-verify`, `disable`) |
| `DB_POOL_MAX` | `10` | Max connections per API instance |
| `DB_STATEMENT_TIMEOUT_MS` | `15000` | Per-statement query timeout in ms |
| `DB_IDLE_IN_TX_TIMEOUT_MS` | `30000` | Idle-in-transaction session timeout in ms |
| `PUBLIC_BASE_URL` | empty | **Required.** Public URL of the API, no trailing slash, e.g. `https://api.pillpal.example`. Photo URLs are built from it |
| `CORS_ORIGINS` | any origin in dev | **Required in production.** Comma-separated explicit `http://`/`https://` origins (no wildcard `*`). Server fails closed at startup if missing |
| `TRUST_PROXY` | `0` | Number of reverse proxies in front of Node (usually `1`). **Required behind nginx / a load balancer**, or the rate limiter sees only the proxy's IP |
| `ACCESS_TTL_SEC` | `900` | 15 minutes. Leave |
| `REFRESH_TTL_SEC` | `2592000` | 30 days |
| `BCRYPT_COST` | `10` | 10-12. Higher is slower to log in |
| `UPLOAD_DIR` | `uploads/public` | Absolute path on a **persistent** disk. Public listing photos |
| `PRIVATE_DIR` | `uploads/private` | Absolute path on a persistent disk. Prescriptions. **Must not be served by the web server** |
| `AUTH_RATE_LIMIT` | `30` | Shared `/auth/*` + `change-password` requests / minute / IP |
| `WRITE_RATE_LIMIT` | `30` | Listing/request write calls / minute / user |
| `HANDOVER_RATE_LIMIT` | `60` | Partner handover preview/receive/release calls / minute / user |
| `QR_HMAC_SECRET` | falls back to `JWT_SECRET` | **Recommended in production (16+ chars).** Separates QR signing from `JWT_SECRET` so rotating `JWT_SECRET` does not invalidate live handover QRs |
| `STORAGE_DRIVER` | `disk` | `disk` (single server) or `s3` (S3/MinIO/R2 object storage for multi-instance deployments) |
| `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_PUBLIC_BASE_URL` | unset | Required when `STORAGE_DRIVER=s3` |
| `ADMIN_RATE_LIMIT` | `120` | Admin API calls / minute / user |
| `SEARCH_RATE_LIMIT` | `60` | Search & catalog requests / minute / IP |
| `EXPIRY_JOB_INTERVAL_MS` | `900000` | 15 min. Background expiry job (section 7) |
| `LOG_REQUESTS` | on in dev, **off in production** | Set `true` to log every request |
| `ENABLE_DEMO` | on in dev, **off in production** | Keep off. Enables `POST /demo/advance` |
| `SEED_DEMO` | on in dev, **off in production** | Keep off. Seeds fake users and listings with known passwords |
| `DEMO_OTP` | `123456` in dev | **Must be unset in production.** The server **throws at start** if it is set |

What the server refuses or forces when `NODE_ENV=production`:

- Missing, short (< 16 chars), low-entropy, or placeholder/example `JWT_SECRET` (or `QR_HMAC_SECRET` when set): refuses to start.
- Missing or invalid `DATABASE_URL`: refuses to start (in-memory fallback is disabled in production).
- Missing, empty, or wildcard `CORS_ORIGINS`: refuses to start (fail-closed).
- Non-empty `DEMO_OTP`, `ENABLE_DEMO=true` (or `1`), or `SEED_DEMO=true` set: refuses to start.
- Demo route `/api/v1/demo/advance` is never mounted when `NODE_ENV=production` / `isProd` (`demoAdvance` also refuses defensively).
- `config.demoOtp` is always `null`, so real random OTPs are used.

Generate strong independent secrets for production (`JWT_SECRET` and `QR_HMAC_SECRET`) — never reuse `.env.example` placeholder strings:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## 2. Pre-flight checklist

- [ ] `DATABASE_URL` set and the database proven with the tests ([`DATABASE_HANDOFF.md`](DATABASE_HANDOFF.md) section 13)
- [ ] `NODE_ENV=production`, strong `JWT_SECRET`, **no** `DEMO_OTP`, `ENABLE_DEMO` and `SEED_DEMO` off
- [ ] **A real SMS provider is wired** (section 6). Today OTPs are only printed to the log, so nobody can register
- [ ] HTTPS in front of the API (section 3). Never serve it over plain HTTP
- [ ] `PUBLIC_BASE_URL` is the public HTTPS address; `CORS_ORIGINS` and `TRUST_PROXY` set
- [ ] `UPLOAD_DIR` and `PRIVATE_DIR` on persistent storage, **outside** the code folder, included in backups
- [ ] Real partners loaded, first admin / reviewer / partner staff created (database guide, sections 3 and 9)
- [ ] Only **one** API instance, or the notes in section 7 are handled
- [ ] Backups scheduled and one restore tested (section 8)
- [ ] Flutter app built with `--dart-define=API_URL=https://api.pillpal.example` and `--dart-define=SHOW_DEMO_HINT=false`
- [ ] `GET /health` is monitored

## 3. HTTPS and reverse proxy (nginx example)

Node should listen on `127.0.0.1:3000` and nginx should terminate TLS.

```nginx
server {
  listen 443 ssl http2;
  server_name api.pillpal.example;
  ssl_certificate     /etc/letsencrypt/live/api.pillpal.example/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/api.pillpal.example/privkey.pem;

  client_max_body_size 30m;            # 5 photos x 5 MB + form fields. The API itself enforces 5 MB per file

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
server { listen 80; server_name api.pillpal.example; return 301 https://$host$request_uri; }
```

With one nginx in front, set `TRUST_PROXY=1`. Certificates: `certbot --nginx -d api.pillpal.example` (free, auto-renewing).
Do **not** add an nginx `location /uploads` or point nginx at `PRIVATE_DIR`. Photos are served by the API at `/files/...`, and prescriptions only through an authorised API call.

## 4. Running it

Install only production dependencies, then start:

```bash
cd backend
npm ci --omit=dev
NODE_ENV=production npm start
```

`sharp` (image processing) installs a prebuilt binary for common Linux, macOS and Windows platforms. On Alpine Linux use a `node:20-bookworm-slim` base image instead.

### Option A: systemd (a plain Linux VM)

`/etc/systemd/system/pillpal-api.service`:

```ini
[Unit]
Description=PillPal API
After=network.target postgresql.service

[Service]
WorkingDirectory=/opt/pillpal/backend
EnvironmentFile=/etc/pillpal/api.env      # KEY=value lines (NODE_ENV, JWT_SECRET, DATABASE_URL, ...) chmod 600
ExecStart=/usr/bin/node src/server.js
Restart=always
RestartSec=3
User=pillpal
# Hardening
NoNewPrivileges=true
ProtectSystem=full
ReadWritePaths=/var/lib/pillpal

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now pillpal-api
journalctl -u pillpal-api -f        # logs
```

When using an `EnvironmentFile`, do not put `export` or quotes around values.

### Option B: pm2

```bash
npm i -g pm2
NODE_ENV=production pm2 start src/server.js --name pillpal-api
pm2 save && pm2 startup
```

Keep it at **one** instance (do not use cluster mode, see section 7).

### Option C: Docker

`backend/Dockerfile` (not in the repo yet, create it):

```dockerfile
FROM node:20-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV NODE_ENV=production PORT=3000 UPLOAD_DIR=/data/public PRIVATE_DIR=/data/private
VOLUME ["/data"]
EXPOSE 3000
USER node
CMD ["node", "src/server.js"]
```

```bash
docker build -t pillpal-api backend
docker run -d --name pillpal-api --restart unless-stopped -p 127.0.0.1:3000:3000 -v pillpal-data:/data \
  -e JWT_SECRET=... -e DATABASE_URL=... -e PUBLIC_BASE_URL=https://api.pillpal.example -e TRUST_PROXY=1 \
  pillpal-api
```

Add a `.dockerignore` with `node_modules`, `uploads`, `.env`, `.git`. If `/data` is a bind mount, its owner must be the container's `node` user (uid 1000).

## 5. Secrets and rotating `JWT_SECRET`

`JWT_SECRET` signs access tokens. Handover QR codes use `QR_HMAC_SECRET` when set (recommended in production, 16+ chars), falling back to `JWT_SECRET` if `QR_HMAC_SECRET` is omitted. Changing `JWT_SECRET`:

- logs everyone out of their current access token (refresh tokens are separate, stored in the database, so sessions are renewed by the app);
- leaves live QR codes unaffected if `QR_HMAC_SECRET` is set independently; if `QR_HMAC_SECRET` is unset, rotating `JWT_SECRET` invalidates currently shown QR codes (`ERR_QR_INVALID`), while the 6-character code printed under each QR still works.

Never commit `.env`. Store secrets in your host's secret manager or a `chmod 600` file.

## 6. Things you must still plug in

| Need | Where | How |
|---|---|---|
| **Real SMS (OTP)** | [`src/sms.js`](../src/sms.js) | Set `SMS_PROVIDER=webhook` (`SMS_WEBHOOK_URL`, `SMS_API_KEY`, `SMS_SENDER_ID`) or `SMS_PROVIDER=twilio` (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`). OTP bodies are never logged in production |
| **Push notifications** | [`src/push.js`](../src/push.js) | Set `PUSH_PROVIDER=fcm` (`FCM_PROJECT_ID`, `FCM_ACCESS_TOKEN`) or `PUSH_PROVIDER=webhook` (`PUSH_WEBHOOK_URL`). `notify()` automatically dispatches localized push notifications and prunes unregistered device tokens |
| **Email notifications** | [`src/email.js`](../src/email.js) | Set `EMAIL_PROVIDER=webhook` (`EMAIL_WEBHOOK_URL`, `EMAIL_API_KEY`, `EMAIL_FROM`) |
| **Object storage** | [`src/files.js`](../src/files.js) | Set `STORAGE_DRIVER=s3` (`S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_PUBLIC_BASE_URL`) for S3/MinIO/R2 multi-instance deployments |
| **Several API instances** | rate limiter, expiry job | See section 7 |
| **Reviewer / partner / admin web portals** | separate project | All endpoints exist and are tested (API reference sections 9-11) |

Check how `createApp` receives dependencies at the top of [`src/app.js`](../src/app.js) (`deps.repo`, `deps.clock`, `deps.sms`, `deps.storage`).

## 7. Background job and scaling

`server.js` runs `runExpiryJob` every `EXPIRY_JOB_INTERVAL_MS`. It expires unanswered requests (48 h), unused drop-off codes (7 days), flags uncollected medicine, and unpublishes listings that fell under the minimum validity.
It is **idempotent**, so running it twice is harmless, and `POST /admin/jobs/expiry` runs it on demand. It is wrapped in per-item transactions, so a failure in one item does not stop the others.

- **One instance:** nothing to do.
- **Several instances:** every instance runs the job. That is safe (idempotent, and each step re-reads the row inside its transaction) but wasteful. Run it from only one instance, or add `pg_try_advisory_lock` around it.
- The **rate limiter is in memory per instance**. With N instances the effective limit is N times higher. Use a Redis-backed store (for example `rate-limit-redis`) if that matters.
- File storage on local disk is **not shared** between instances. Use S3 or a shared volume before scaling out.

## 8. Backups and uploads

| What | How often | How |
|---|---|---|
| PostgreSQL | daily + before every upgrade | `pg_dump -Fc -f pillpal-$(date +%F).dump "$DATABASE_URL"` |
| `UPLOAD_DIR` and `PRIVATE_DIR` | daily | `rsync` or a volume snapshot. Photos and prescriptions are **files**, not in the database |
| Restore test | once now, then every quarter | `pg_restore -d newdb file.dump`, start the API against it, open `/health` |

Keep prescriptions encrypted at rest (encrypted disk or bucket encryption) and retention-limited according to the privacy policy.

## 9. Monitoring and logs

- `GET /live` returns `200 {"status":"alive","repo":"..."}` (process liveness).
- `GET /health` and `GET /ready` execute a `SELECT 1` database check via `repo.ping()`: returning `200` when reachable and `503 {"status":"error"|"not_ready","code":"ERR_DB_UNAVAILABLE"}` without leaking connection details if the database is down.
- Logs go to stdout. Request logging is off in production unless `LOG_REQUESTS=true`. Unexpected errors print as `[error]` with the stack. Clients only receive `ERR_INTERNAL`.
- Never log OTP codes, passwords, tokens or prescription contents.
- Watch for: a growing count of `AUTH_LOGIN_FAILED` and `ERR_RATE_LIMIT` (attack), `ERR_INTERNAL` (bug), and `slaBreached: true` on `/reviews/queue` (reviewers are late).
- The audit log (`GET /admin/audit`) is your record of who did what. Set a retention policy.

## 10. Upgrades

```bash
git pull
npm ci --omit=dev
# apply new SQL migrations first, then
sudo systemctl restart pillpal-api
```

On `SIGTERM` the server stops accepting connections, closes the repo (database pool) and exits, so restarts do not cut requests in half.
Database changes must be backward compatible with the **old** code for the few seconds of a restart (add columns first, remove them in a later release).

## 11. Mobile app configuration

| Build | Flag |
|---|---|
| Point at the server | `--dart-define=API_URL=https://api.pillpal.example` |
| Hide the demo OTP hint | `--dart-define=SHOW_DEMO_HINT=false` |

Release builds on Android need `INTERNET` (already added to the manifest) and HTTPS. Plain `http://` is blocked by default on modern Android and iOS.
