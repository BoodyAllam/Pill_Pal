# PillPal Final Integration Test Report

Date: 2026-12-21  
Environment: Windows 11, Node.js 22.18.0, npm 10.9.3, Java OpenJDK 17.0.21.1, Android SDK (`platforms;android-35`, `platforms;android-36`, `build-tools;36.0.0`, `platform-tools 37.0.3`, `ndk;28.2.13676358`, `cmake;3.22.1`), Flutter 3.50.2, Dart 3.14.2, PostgreSQL 16.16, Chrome 159

## Result

The integrated PillPal project (Backend + PostgreSQL + Staff Web Portal + Flutter Mobile App + Verified Android APKs) is ready for an academic demonstration of the free medicine donation and redistribution workflow. It is not certified for real clinical or production deployment; live SMS/FCM/Email/S3 credentials, production signing keystore, production secrets, infrastructure, and medical/legal approvals remain external requirements.

## Executed Verification

| Check | Actual Result |
|---|---|
| Clean standalone backend archive (`PILLPAL_BACKEND_FINAL.zip`) extraction + `npm ci` | Passed; 136 packages installed |
| Dependency audit (`npm audit --omit=dev`) | Passed; 0 vulnerabilities |
| Backend regression (`npm test`) | 108 passed, 0 failed, 0 skipped |
| PostgreSQL 16.16 integration (`npm run test:pg`) | 113 passed, 0 failed, 0 skipped |
| Schema and migration simulation (`npm run db:check`) | Passed; 19 tables, 5/5 migrations |
| Real PostgreSQL 16.16 migrations (`db:migrate` + `db:status`) | Passed; 001-005 applied, 0 pending, 0 mismatched |
| Flutter static analysis (`flutter analyze`) | Passed; No issues found |
| Flutter offline unit/widget suite (`flutter test --no-pub`) | 14 passed; 8 live cases skipped when `PILLPAL_LIVE_API` unset |
| Flutter live API suite against real PostgreSQL 16.16 (`test/api_live_test.dart`) | 9 passed, 0 failed, 0 skipped |
| Staff portal real Chrome integration (`portal-e2e.test.js`) | 1 passed, 0 failed, 0 skipped |
| Integrated Academic Debug APK (`pillpal-mobile-academic-debug.apk`) | Built (`167,850,623` bytes), `aapt2` & `apksigner` verified (`API_URL=http://10.0.2.2:3000`, `ENABLE_OFFLINE_DEMO=false`) |
| Production-HTTPS Release APK (`pillpal-mobile-release.apk`) | Built (`56,584,367` bytes), `aapt2` & `apksigner` verified (`PRODUCTION=true`, `API_URL=https://api.pillpal.example`, `ENABLE_OFFLINE_DEMO=false`, `SHOW_DEMO_HINT=false`) |
| Flutter Web release build (`flutter build web --release --no-tree-shake-icons`, 2026-12-20) | Passed on prior run; web build cache cleaned prior to source archive packaging |
| Android emulator / physical device runtime execution | Not executed: hardware virtualization disabled (`VirtualizationFirmwareEnabled = False`) and no physical Android device attached (`adb devices -l` empty) |

Skipped tests are not counted as passed. The 8 live Flutter cases skipped during the offline command were executed separately against a clean PostgreSQL 16.16-backed API server and all 9 live test cases passed.

## Android Networking & Security Verification

- `mobile/android/app/src/main/AndroidManifest.xml` declares `android.permission.INTERNET` only, with no `usesCleartextTraffic` and no `networkSecurityConfig`. Verified via `aapt2 dump xmltree` on `pillpal-mobile-release.apk`: Android 9+ strictly enforces HTTPS in release builds.
- `mobile/android/app/src/debug/AndroidManifest.xml` + `mobile/android/app/src/debug/res/xml/network_security_config.xml` limit cleartext HTTP exclusively to debug builds and strictly to `10.0.2.2`, `localhost`, and `127.0.0.1` (`android:debuggable=true` confirmed in `pillpal-mobile-academic-debug.apk`).
- Offline mock fallback is disabled in `pillpal-mobile-academic-debug.apk` (`ENABLE_OFFLINE_DEMO=false`) and in `pillpal-mobile-release.apk` (`PRODUCTION=true`, `ENABLE_OFFLINE_DEMO=false`, `SHOW_DEMO_HINT=false`), with `AppState.isConfigMissing` failing closed whenever `!useApi && !allowOfflineDemo`.
- Note: `pillpal-mobile-release.apk` uses Android's debug keystore in `build.gradle.kts` until a release signing keystore is provisioned.

## Build Environment Notes

- **Windows non-ASCII path workaround:** Because this workspace path contains Arabic characters (`سطح المكتب`), native Windows tools (`gradlew.bat` JVM classpath handling and Dart font subsetting) fail when invoked directly inside the non-ASCII path. Copying `mobile/` cleanly to an ASCII build path resolved Gradle wrapper execution and enabled full font icon tree-shaking (`99%` reduction) in `assembleRelease`.
- **AGP 9.3.1 subproject lint workaround:** `android/build.gradle.kts` disables `lintVital*` tasks on subprojects to avoid a known AGP 9.3.1 Android Lint crash in third-party `image_picker_android`'s `ExifDataCopier.java` during `assembleRelease`.
- **Android emulator / physical device blocker:** `Get-CimInstance Win32_Processor` reports `VirtualizationFirmwareEnabled = False` on `13th Gen Intel(R) Core(TM) i7-13700HX` (BIOS left untouched), and `adb devices -l` lists no physical Android device. To test on a real device, enable USB debugging and install `release/pillpal-mobile-academic-debug.apk` via `adb install -r release/pillpal-mobile-academic-debug.apk` (with `adb reverse tcp:3000 tcp:3000` if using `localhost:3000`, or run directly against an Android emulator using `10.0.2.2:3000` on a virtualization-enabled host).

## Delivered Archives & SHA-256 Checksums

- `PILLPAL_BACKEND_FINAL.zip` (`222,348` bytes) — SHA-256: `7076a78305a36277dfeefd4be2a1984238c665aa60d2060202fa9254b2d82b1a`
- `release/pillpal-mobile-academic-debug.apk` (`167,850,623` bytes) — SHA-256: `cf69e8b6bb8a62f55aa62517d2c2567115c6fc4b93dabacfe1b3e7cc12bb5c2a`
- `release/pillpal-mobile-release.apk` (`56,584,367` bytes) — SHA-256: `ebdf16bc81aac7af098d8556e314e43bcab0325ddb552e6329f0b099466f89fa`
- `PILLPAL_COMPLETE_PROJECT_FINAL.zip` — checksum recorded in `PILLPAL_COMPLETE_PROJECT_FINAL.zip.sha256` upon final packaging.
