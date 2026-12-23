# PillPal — Integrated Project (Backend + Mobile + Staff Web Portal)

## Architecture Overview
- **`backend/`**: Node.js 20.12+ / Express 5 REST API with Zod validation, JWT + rotating refresh tokens (`tokenVersion` immediate revocation), `bcryptjs`, `multer` + `sharp` EXIF-stripping, 19-table PostgreSQL schema (`migrations/001`–`005`) + in-memory repository parity, and GoF Singleton, Abstraction-Occurrence, and Observer design patterns.
- **`mobile/`**: Flutter mobile application (`Guest`, `Donor`, `Seeker` / `MEMBER` role), supporting English LTR & Arabic RTL, `flutter_secure_storage` token persistence, concurrency-safe refresh/logout isolation, dynamic catalog/governorate/partner loading, photo replacement & resubmission, plus an explicitly labeled Academic Offline Demo mode (disabled in `PRODUCTION=true`).
- **`portal/`**: Responsive Staff Web Portal (`ADMIN`, `REVIEWER`, `PARTNER_STAFF`, `AUDITOR`) communicating strictly via authenticated REST calls to `backend/`.
- **`docs/`**: Reconciled `API_CONTRACT.md`, `DESIGN_PATTERNS_AND_UML.md`, `REQUIREMENTS_TRACEABILITY_MATRIX.md`, `FINAL_INTEGRATION_TEST_REPORT.md`, OpenAPI 3.0.3, Postman collection/environment, and team artifacts.
- **`release/`**: Verified Android APKs (`pillpal-mobile-academic-debug.apk` configured for `http://10.0.2.2:3000` with `ENABLE_OFFLINE_DEMO=false`, and `pillpal-mobile-release.apk` configured for `PRODUCTION=true` HTTPS with `ENABLE_OFFLINE_DEMO=false`) plus `.sha256` checksums.
- **`scripts/`**: Windows PowerShell setup (`setup.ps1`), start (`start.ps1`), and stop (`stop.ps1`) scripts.

## Demo Seeded Accounts (Development Only, `SEED_DEMO=true`)
All seeded accounts use password **`Password1`** and dev OTP **`123456`** (disabled automatically in `NODE_ENV=production`):

| Role | Mobile | Portal / App | Notes |
|---|---|---|---|
| `MEMBER` | `01000000000` | Flutter Mobile App | Seeded listings & requests (`collectionCode: PL4N8R`) |
| `REVIEWER` | `01111111111` | Staff Web Portal | Reviews pending queue + 5-point checklists |
| `PARTNER_STAFF` | `01222222222` | Staff Web Portal | Assigned to partner `p1` (El Ezaby Nasr City) |
| `AUDITOR` | `01333333333` | Staff Web Portal | Read-only audit log & review history |
| `ADMIN` | `01555555555` | Staff Web Portal | Full system administration & parameters |

## Quick Start (Windows PowerShell)
1. **Setup**:
   ```powershell
   .\scripts\setup.ps1
   ```
2. **Start Backend + Staff Web Portal**:
   ```powershell
   .\scripts\start.ps1
   # Optional with real PostgreSQL:
   .\scripts\start.ps1 -DatabaseUrl "postgres://user:pass@localhost:5432/pillpal"
   ```
   - Backend API: `http://localhost:3000` (`/health`, `/api/v1/*`)
   - Staff Web Portal: `http://localhost:4173`
3. **Run Flutter Mobile App**:
   ```powershell
   cd mobile
   flutter run -d chrome --dart-define=API_URL=http://localhost:3000
   # Android Emulator (Academic Debug APK in release/ targets 10.0.2.2:3000 with offline mock fallback disabled):
   flutter run --dart-define=API_URL=http://10.0.2.2:3000 --dart-define=ENABLE_OFFLINE_DEMO=false
   # Build Academic Debug APK:
   flutter build apk --debug --dart-define=API_URL=http://10.0.2.2:3000 --dart-define=ENABLE_OFFLINE_DEMO=false
   # Build Production-HTTPS Release APK:
   flutter build apk --release --dart-define=PRODUCTION=true --dart-define=API_URL=https://... --dart-define=ENABLE_OFFLINE_DEMO=false --dart-define=SHOW_DEMO_HINT=false
   ```
   Release Android builds (`src/main/AndroidManifest.xml`) enforce HTTPS strictly; cleartext HTTP to `10.0.2.2`, `localhost`, and `127.0.0.1` is scoped exclusively to debug builds (`src/debug/`). If building APKs or Web bundles on a Windows path with non-ASCII folder names (e.g. Arabic Desktop), build from an ASCII copy/directory or pass `--no-tree-shake-icons` for web builds.
4. **Stop Services**:
   ```powershell
   .\scripts\stop.ps1
   ```

## Verified Academic Demo Status

The integrated release passed 108 backend regression tests, 113 real PostgreSQL 16.16 tests, 14 Flutter offline tests, 9 Flutter live PostgreSQL API tests, 1 real-browser Chrome staff portal workflow, clean `flutter analyze`, and both Android Debug and Release APK builds (`aapt2` + `apksigner` verified) on 2026-12-21. Physical Android device / emulator execution remains unverified on this host (`VirtualizationFirmwareEnabled = False` and no physical Android device attached via ADB). See [`docs/FINAL_INTEGRATION_TEST_REPORT.md`](docs/FINAL_INTEGRATION_TEST_REPORT.md) for exact results and checksums.

## External Integrations & Policy Decisions
- **SMS (`src/sms.js`), FCM (`src/push.js`), Email (`src/email.js`), S3/R2 (`src/files.js`)**: Provider adapters implemented and mock-tested; live delivery requires real third-party credentials in `.env`.
- **Medical Policies & Unconfirmed Scope**: Minimum validity days (`90`), restricted medicine terms, and partner acceptance rules are configurable via `SystemConfiguration` (`PUT /api/v1/admin/params`) and require qualified pharmacist/supervisor approval before clinical deployment. Commercial purchase/payment/delivery (`diagram .png`) is excluded as unconfirmed scope.
