# PillPal - Flutter front end

Mobile app for **PillPal** ("Share Medicines, Spread Care"), built from `PillPal_SRS.docx`.
It covers the Guest, Donor and Seeker roles on Android, iOS and web.
Reviewer, Partner and Admin portals are separate web portals in the SRS and are **not** part of this app.

> The app has **two modes**. By default it runs on **mock data in memory**, so every screen can be demoed with no server.
> With --dart-define=API_URL=... it talks to the real backend in [../backend](../backend). See [Run against the backend](#run-against-the-backend).

## Run it

```bash
flutter pub get
flutter run            # pick a device / emulator
flutter run -d chrome  # quickest way to demo
flutter test           # 12 offline tests (8 more live-API tests are skipped unless PILLPAL_LIVE_API is set)
flutter analyze        # must stay clean
```

Demo login: `01000000000` / `Password1`. Demo OTP code: `123456`.
Profile tab -> "Simulate next step" plays the reviewer/partner role: it approves your pending listings and moves requests forward (accepted -> ready for collection -> completed).

## Structure

```
lib/
  main.dart                    App root, theme, locale, RTL, login gate
  core/
    app_state.dart             ALL state (ChangeNotifier). Mock mode + API mode in one place.
    mock_seed.dart             Offline demo data (mock mode only)
    models.dart                Listing, MedRequest, Partner, statuses (SRS 4.1)
    data.dart                  Governorates, partners, demo catalog, business thresholds (BR-06)
    strings.dart               Every UI string in English + Arabic
    theme.dart                 Colours, Material 3 theme, status colours
    utils.dart                 Fuzzy search, validators, date/distance formatting
  api/
    api_client.dart            REST client: JSON + multipart, bearer token, refresh rotation, error-code -> string key
    api_mappers.dart           API JSON -> app models
  widgets/common.dart          Shared widgets (cards, chips, banners, dialogs)
  screens/
    auth_screens.dart          Welcome, register, OTP, login, reset password
    shell.dart                 Bottom navigation (member) and guest shell
    home_screen.dart           Home + "how it works"
    search_screen.dart         Search, filters, sort
    listing_detail_screen.dart Listing detail (seeker + donor view)
    request_form_screen.dart   Request form + prescription upload
    add_listing_screen.dart    My listings + 4-step add-medicine flow + edit
    requests_screens.dart      Requests list, detail, timeline, QR / drop-off code
    notifications_screen.dart  Notification centre + preferences
    profile_screens.dart       Profile, edit, change password, policies, about
    report_screen.dart         Report a listing
test/widget_test.dart          SRS rule tests + UI walkthrough (EN + AR)
test/api_live_test.dart        End-to-end tests of AppState against a running backend (opt-in)
```

## Language and RTL

All strings live in `core/strings.dart` as `key: [English, Arabic]`. Use `context.t('key')`.
Missing key -> the key itself is shown, so gaps are easy to spot.
`main.dart` wraps the app in a `Directionality` driven by the selected language, so every screen flips automatically.
Use `EdgeInsetsDirectional` / `AlignmentDirectional` / `PositionedDirectional` for anything that must mirror.

## SRS coverage

| SRS | Where |
|---|---|
| FR-UAM-01..05, 08 | `auth_screens.dart`, `profile_screens.dart` (OTP: 6 digits, 5 min, 3 attempts, resend after 60 s) |
| FR-UAM-03 | Policy acceptance checkbox on register |
| FR-LST-01..03, 05..07 | `add_listing_screen.dart` (2-5 photos, <=5 MB, min 90 days validity, declaration, edit/withdraw) |
| FR-LST-04 | Restricted-name check in step 1 (early UX hint; backend must enforce) |
| FR-SRC-01..04, 06 | `search_screen.dart` (fuzzy match, filters ANDed, distance rounded to 0.5 km, no exact address) |
| FR-REQ-01..06 | `request_form_screen.dart`, `requests_screens.dart` (limit 3, 48 h response, cancel with reason) |
| FR-HND-01 | QR / drop-off code card, single use, valid 7 days |
| FR-NTF-01, 03, 04 | `notifications_screen.dart` (bilingual, preferences, mandatory safety notices) |
| FR-TRS-01 | `report_screen.dart` |
| NFR-USA-01 | Arabic RTL + English LTR on every screen |
| NFR-USA-02 | 4-step add flow |
| BR-05 | `SafetyBanner` at request and collection |

Not in the MVP (SRS "Phase 2" / "Could"): barcode scan, saved-search alerts, masked chat, national ID, social login, ratings UI.

## Run against the backend

1. Start the API (see [../backend/README.md](../backend/README.md)). Set `PUBLIC_BASE_URL` to the address the **phone** can reach, otherwise listing photos will not load:

   ```powershell
   cd ../backend
   npm install
   $env:PUBLIC_BASE_URL='http://localhost:3000'; npm run dev
   ```

2. Run the app with the API address:

   | Where the app runs | Command |
   |---|---|
   | Chrome / Windows desktop | `flutter run -d chrome --dart-define=API_URL=http://localhost:3000` |
   | Android emulator | `flutter run --dart-define=API_URL=http://10.0.2.2:3000` (start the API with `PUBLIC_BASE_URL=http://10.0.2.2:3000`) |
   | Real phone on the same Wi-Fi | `flutter run --dart-define=API_URL=http://<PC-IP>:3000` |

   Without `API_URL` the app stays in offline mock mode.
   Add `--dart-define=SHOW_DEMO_HINT=false` to hide the "Demo code: 123456" line on the OTP screen.

Demo accounts on the seeded backend (password `Password1`, OTP `123456`): `01000000000` (member), `01111111111` (reviewer), `01222222222` (partner staff), `01555555555` (admin).
The app is for members only; staff accounts are refused with a clear message (they use the web portals).

### How the connection works

* `AppState` is the only thing the screens talk to. Every method that changes data is `async` and returns an **error key** (a key of `strings.dart`) or `null`. Screens show `context.t(err)`.
* The server sends `{code, message}`; `errorKeyFor` in `api_client.dart` maps `code` to a translated string, so errors appear in English or Arabic. Network failures give `err_network`.
* After every successful change `AppState.refresh()` reloads listings, requests, notifications and preferences, and it also runs every 30 s while logged in. Pull down on the lists to refresh by hand.
* Access tokens last 15 min. `ApiClient` refreshes them automatically (refresh tokens rotate, one refresh at a time). If the refresh fails the user is returned to the login screen.
* Handover codes are shown exactly as the server returns them. The donor gets the drop-off code only while a request is awaiting drop-off; the seeker gets the collection code only when it is ready for collection. The QR is the server-signed `qr` string.
* The Profile > "Simulate next step" button calls `POST /api/v1/demo/advance` (disabled in production with `ENABLE_DEMO=false`).
* `governorateId` 1-19, partner ids `p1`-`p4` and catalogue ids `c1`-`c10` match the backend seed. If the DB team adds rows, extend `core/data.dart` too (or load them from `/governorates`, `/partners`, `/catalog`).

Full endpoint, rules and database contract: [docs/API_CONTRACT.md](docs/API_CONTRACT.md).
Rules checked in the app for UX only (restricted list, 90-day validity, request limit) are enforced again by the server.

### Live tests

`test/api_live_test.dart` drives `AppState` against a real server (login, requests, accept, cancel, notifications, profile, report, register + OTP, listing with photos, demo advance, network error). It is skipped unless you set the address:

```powershell
cd ../backend; $env:PORT='3111'; $env:PUBLIC_BASE_URL='http://localhost:3111'; node src/server.js
# in another terminal
cd ../pillpal; $env:PILLPAL_LIVE_API='http://localhost:3111'; flutter test test/api_live_test.dart
```
## Known gaps / to decide with the team

- OTP is a fixed demo code unless the backend is wired to a real SMS provider. Tokens are kept in memory only, so the user logs in again after a restart; add `flutter_secure_storage` to keep the session.
- Biometric unlock is not built (add `local_auth`).
- Distances come from the server, measured from the chosen governorate. Exact distance from the user needs device location (`lat`/`lng` query params are already supported by the API) and the map provider chosen in SRS 2.4.
- EXIF stripping (FR-LST-02) is done by the server (photos are re-encoded).
- Push notifications are in-app only; add FCM/APNs and call `POST /api/v1/devices` with the token.
- The `build/` folder is generated and can be deleted.
