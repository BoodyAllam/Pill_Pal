# Troubleshooting

Find your symptom, apply the fix. If you are stuck, run `npm test` first: if the tests pass, the code is fine and the problem is your environment or configuration.

## Installing and starting

| Symptom | Cause | Fix |
|---|---|---|
| PowerShell: `npm : File ...npm.ps1 cannot be loaded because running scripts is disabled` | Windows execution policy | Use `npm.cmd install`, `npm.cmd run dev`, `npm.cmd test`. Or once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| `npm` or `node` "is not recognized" | Node not installed or not on PATH | Install Node 20.12+ from nodejs.org, open a **new** terminal, check `node -v` |
| `process.loadEnvFile is not a function`, or syntax errors on start | Node older than 20.12 | Upgrade Node. `engines.node` is `>=20.12` |
| `Error: JWT_SECRET must be set (at least 16 characters).` | `NODE_ENV=production` without a secret, or a secret under 16 chars | Set `JWT_SECRET` (see `.env.example` for the generator command) |
| `Error: DEMO_OTP must not be used in production.` | `DEMO_OTP` is set while `NODE_ENV=production` | Remove `DEMO_OTP` from the environment and from `.env` |
| `EADDRINUSE: address already in use :::3000` | Another process uses the port, often an old server | Change `PORT`, or find it: `netstat -ano \| findstr :3000` then `taskkill /PID <pid> /F` (Windows) / `lsof -i :3000` (macOS, Linux) |
| `Error: CORS_ORIGINS must be ...` | `NODE_ENV=production` without explicit `CORS_ORIGINS` (or using `*`) | Set `CORS_ORIGINS` to comma-separated explicit origins (e.g. `https://portal.pillpal.example`) |
| `Database startup failed: ...` | `DATABASE_URL` points to an unreachable or misconfigured PostgreSQL server | Start PostgreSQL, verify host/port/SSL (`DB_SSL`), or unset `DATABASE_URL` in local dev to use memory mode |
| `Error: DATABASE_URL must be set in production` | `NODE_ENV=production` without `DATABASE_URL` | Set `DATABASE_URL=postgres://...` (in-memory fallback is disabled in production) |
| `Refusing to run automated tests against database ...` | `TEST_DATABASE_URL` points to a non-test DB name | Use an explicit test DB name containing `test` (e.g. `pillpal_test`), never `DATABASE_URL` |
| `sharp` fails to install or load | No prebuilt binary for your platform (Alpine, very old OS, unusual CPU) | Use a glibc image (`node:20-bookworm-slim`), update npm, `npm rebuild sharp`. Check Node and OS versions |
| Install or run fails in a folder with Arabic or very long characters in the path | Some native tools and bundlers dislike non-ASCII paths | Copy the project to a plain path such as `C:\dev\pillpal` |
| `.env` changes are ignored | A real environment variable with the same name exists (it wins), or `.env` is not in `backend/` | `echo $env:PORT` (PowerShell) / `echo $PORT`. Remove the variable, or edit `backend/.env` |
| `npm start` prints `repo=memory` | `DATABASE_URL` is not set in this process | Set it in the same shell, or in `.env` |

## Data

| Symptom | Cause | Fix |
|---|---|---|
| All users, listings and requests vanish after a restart | The in-memory repo is active (`/health` shows `"repo":"memory"`) | Connect PostgreSQL (database guide). This is expected until then |
| Demo accounts missing in production | `SEED_DEMO` is off in production, by design | Create real staff accounts with SQL (database guide, section 9) |
| Partner list empty, or "Choose an active partner" (`ERR_PARTNER_INVALID`) | Partner `status` is not `ACTIVE`, or `license_expiry` is in the past | Update the partner row. Seed partners are valid until 2030-12-31 |
| `ERR_GOVERNORATE_INVALID` | Reference data not loaded in the database | Run `npm run db:reference -- reference-data.sql` and apply that file with `psql -f` |
| A listing never appears in search | It is not `APPROVED` yet, is your own listing, has under 90 days validity, or has no stock left | Approve it as a reviewer, search with another account, check `GET /admin/params` |
| Quantity in search is lower than the listing | Search shows the **available** quantity (total minus requests already promised) | Expected |
| Time-based rules seem not to work (48 h, 7 days) | The expiry job runs every 15 min (`EXPIRY_JOB_INTERVAL_MS`) | Run it now as admin: `POST /admin/jobs/expiry` |

## Photos and files

| Symptom | Cause | Fix |
|---|---|---|
| Listing photos show a broken image in the app | `PUBLIC_BASE_URL` is unset or points at an address the phone cannot open (`localhost` inside an emulator is the emulator itself) | Set `PUBLIC_BASE_URL` to the URL the phone uses: emulator `http://10.0.2.2:3000`, real phone `http://<PC LAN IP>:3000`, production the HTTPS domain |
| Photos load on web but not on Android | Plain `http://` blocked on a release build, or the firewall blocks port 3000 | Use HTTPS in production. In dev allow port 3000 in Windows Firewall |
| `422 ERR_IMAGE_INVALID` for a real photo | Unsupported or corrupt file (HEIC support depends on how `sharp` was built) | Convert to JPEG or PNG on the device. Check the file opens |
| `422 ERR_PHOTO_TOO_LARGE` | File over 5 MB | Compress in the app before upload |
| `422 ERR_PHOTO_COUNT` | Fewer than 2 or more than 5 photos | The app must send 2-5 |
| `413` from nginx on upload | `client_max_body_size` too small | Set at least `30m` (deployment guide, section 3) |
| Photos gone after a redeploy | `UPLOAD_DIR` was inside the code folder or a container layer | Point `UPLOAD_DIR` / `PRIVATE_DIR` to a persistent volume and back it up |

## Connecting the Flutter app

| Symptom | Cause | Fix |
|---|---|---|
| App still shows mock data | `API_URL` not passed | Run with `--dart-define=API_URL=http://localhost:3000` |
| Android emulator: connection refused / timeout | `localhost` is the emulator itself | Use `http://10.0.2.2:3000` for **both** `API_URL` and `PUBLIC_BASE_URL` |
| Real phone cannot connect | Wrong IP, different Wi-Fi, firewall | Use the PC's LAN IP (`ipconfig`), same network, allow port 3000 |
| Flutter **web**: "XMLHttpRequest error" / CORS error in the console | `CORS_ORIGINS` set but without the web app's origin | Add the exact origin (`http://localhost:5555`, scheme and port included), or leave empty in development |
| Web works only from one port | Flutter web picks a random port each run | `flutter run -d chrome --web-port 5555` and allow that origin |
| iOS: cleartext HTTP blocked | App Transport Security | Use HTTPS, or add an ATS exception for development only |
| Login works, then everything returns 401 after about 15 min | Access token expired and the app did not refresh | The app refreshes automatically. If it loops, see the next section |

## Authentication

| Symptom | Cause | Fix |
|---|---|---|
| `401 ERR_TOKEN_INVALID` right after login | Server restarted with another `JWT_SECRET`, or the user was blocked or deleted | Log in again. Keep `JWT_SECRET` stable |
| `401 ERR_REFRESH_INVALID` | Refresh tokens **rotate**: each is single use. A client that retries with the old token, or two tabs refreshing at once, will fail | Always store the new pair from every refresh. Serialise refresh calls in the client. On this error send the user to login |
| Everyone is logged out after a restart | Memory repo (refresh tokens lived in memory) | Connect PostgreSQL |
| Handover QR rejected (`ERR_QR_INVALID`) but the typed code works | `JWT_SECRET` changed after the QR was shown | Use the typed code, or have the user reopen the screen |
| `429 ERR_RATE_LIMIT` while developing | More than 30 auth calls / minute / route / IP (a test loop, or all users behind one proxy IP) | Raise `AUTH_RATE_LIMIT` in dev. In production set `TRUST_PROXY` so real IPs are seen |
| All users share one rate limit in production | Behind a proxy without `TRUST_PROXY` | `TRUST_PROXY=1` (one proxy) |
| OTP never arrives | No real SMS provider is wired (only logged) | Development: use `123456` (`DEMO_OTP`). Production: implement `src/sms.js` (deployment guide, section 6) |
| `429 ERR_OTP_RESEND_WAIT` | Resend before 60 s | Wait `details.retryAfterSec` seconds |
| `429 ERR_OTP_ATTEMPTS` | 3 wrong codes | Ask for a new code (`/auth/resend-otp`) after the wait |
| `400 ERR_OTP_INVALID` on resend | No registration or reset is pending for that number | Start again with `/auth/register` or `/auth/forgot-password` |
| Forgot-password says "sent" for a number that is not registered | By design, to prevent account discovery | Expected |
| `422 ERR_MOBILE_INVALID` | Not an Egyptian mobile in the form `010/011/012/015` + 8 digits | Send `01012345678`, no `+20` and no spaces |
| `422 ERR_POLICY_REQUIRED` | `acceptedPolicyVersion` is not `2026-12-v1` | Send the current version (shown in `details.currentVersion`) |

## Permissions and flow errors

| Symptom | Cause | Fix |
|---|---|---|
| `403 ERR_FORBIDDEN` on `/reviews/*`, `/handovers/*`, `/admin/*` | Account role is `MEMBER` | Staff roles are set in the database (database guide, section 9) |
| `403 ERR_WRONG_PARTNER` | Staff `partner_id` differs from the request's partner | Use the right staff account, or an `ADMIN` |
| `404 ERR_NOT_FOUND` on a request you think exists | You are not the seeker, donor or its staff. Other people's requests are hidden as 404 on purpose | Use the right account |
| `404 ERR_CODE_INVALID` | Typo, or the code does not exist | Codes are upper-case, 6 characters, no `0 O 1 I` |
| `422 ERR_CODE_WRONG_KIND` | A drop-off code was used for collection, or the reverse | Use `/handovers/drop/preview` + `/receive` for the donor code, `/collect/preview` + `/release` for the seeker code |
| `409 ERR_CODE_USED` | Already scanned | Single use. Check the request status |
| `409 ERR_CODE_EXPIRED` | Older than `codeValidityDays` (7) | The expiry job will expire the request. Seeker requests again |
| `409 ERR_REQUEST_LIMIT` | 3 active requests already | Cancel one, or change `maxActiveRequests` as admin |
| `409 ERR_REQUEST_EXPIRED` | Donor answered after 48 h | The request is now `EXPIRED`. Seeker requests again |
| `422 ERR_EXPIRY_TOO_SOON` | Less than `minValidityDays` (90) left | Use a later date, or lower the parameter as admin |
| `422 ERR_RESTRICTED_MEDICINE` | Name or ingredient matches the restricted list | Expected. An admin edits the list in `/admin/restricted` |
| `ERR_CHECKLIST_INCOMPLETE` | A required checklist key is missing or `false` | `details.missing` lists which. Review keys: `medicineIdentity, expiry, packagingIntegrity, storage, notRestricted`. Inspection keys: `packagingIntact, expiryVerified, sealIntact, matchesListing` |
| The app's "Simulate next step" button fails with 404 | `ENABLE_DEMO` is off | Expected in production. Use the reviewer and partner endpoints instead |

## Tests

| Symptom | Cause | Fix |
|---|---|---|
| Tests fail with `EADDRINUSE` or odd cross-test data | Files running in parallel | Keep `--test-concurrency=1` (already in `npm test`) |
| Tests fail only with `TEST_DATABASE_URL` set | Your `pg-repo.js` differs from the memory repo | Follow the symptom table in the database guide, section 7 |
| A test hangs and never finishes | Open server or unreleased DB client | Check `finally { client.release() }` in `tx`, and that `close()` ends the pool |
| Counting results in PowerShell | The `ℹ` and `✔` symbols break simple filters | `npm.cmd test 2>&1 \| Select-String ' (tests\|pass\|fail) \d+'` |
| `npm run db:check` fails | `schema.sql` has a syntax error or uses something `pg-mem` does not emulate | Fix the SQL. If it is a valid-but-unsupported feature, test it on real PostgreSQL |

## Debugging tips

- `LOG_REQUESTS=true` logs `METHOD /url status` for every call. Unexpected errors always print `[error]` with a stack trace, whatever the setting.
- The audit log tells you what happened: `GET /admin/audit?objectId=<id>` as admin.
- Reproduce with curl or PowerShell (README has examples) before blaming the app.
- Look at `/health`: `{"status":"ok","repo":"postgres"}` confirms which storage is active.
- Use the error `code`, not the message, to find the cause. Every code is listed in [`API_REFERENCE.md`](API_REFERENCE.md) section 13.
