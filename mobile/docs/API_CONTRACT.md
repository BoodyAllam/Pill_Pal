# PillPal - Reconciled API & Data Contract

Base path: `/api/v1`. JSON (except multipart uploads and image/prescription downloads).
Auth: `Authorization: Bearer <access_token>` (15 min TTL; rotating refresh token via `POST /auth/refresh`; immediate `tokenVersion` revocation on password change/reset/block/suspend/delete).
Errors: `{ "code": "ERR_KEY", "message": "...", "details?": ... }`.

## 1. Endpoints — Member Mobile App & Public Reference

| Feature | Method + Path | Auth / Role | Request | Success Response |
|---|---|---|---|---|
| Register | `POST /auth/register` | Public | `{ name, mobile, password, governorateId, acceptedPolicyVersion }` | `202` `{ message }` |
| Verify OTP | `POST /auth/verify-otp` | Public | `{ mobile, code }` | `201` `{ accessToken, refreshToken, user }` |
| Resend OTP | `POST /auth/resend-otp` | Public | `{ mobile }` | `202` `{ message }` |
| Login | `POST /auth/login` | Public | `{ identifier, password }` | `200` `{ accessToken, refreshToken, user }` |
| Refresh | `POST /auth/refresh` | Public | `{ refreshToken }` | `200` `{ accessToken, refreshToken, user }` |
| Logout | `POST /auth/logout` | Public | `{ refreshToken? }` | `204` |
| Forgot Password | `POST /auth/forgot-password` | Public | `{ mobile }` | `202` |
| Reset Password | `POST /auth/reset-password` | Public | `{ mobile, code, newPassword }` | `204` |
| Governorates / Locations | `GET /governorates`, `GET /locations` | Public | - | `200` `[{ id, nameEn, nameAr, lat, lng }]` |
| Categories | `GET /categories` | Public | - | `200` `[{ id, nameEn, nameAr }]` |
| Catalog | `GET /catalog?q=` | Public | `q?` | `200` non-restricted active catalog items |
| Partners | `GET /partners?governorateId=` | Public | `governorateId?` | `200` active & verified partners |
| My Profile | `GET/PATCH/DELETE /users/me` | Authenticated | `{ name?, email?, governorateId?, area?, language? }` | `200` user / `204` deleted |
| Change Password | `POST /users/me/change-password` | Authenticated | `{ currentPassword, newPassword }` | `204` (invalidates all sessions) |
| Notification Prefs | `GET/PUT /users/me/notification-preferences` | Authenticated | `{ push, sms, email }` | `200` `{ push, sms, email }` |
| Device Push Token | `POST /devices` | Authenticated | `{ fcmToken, platform }` | `204` |
| Search Listings | `GET /listings/search` | Optional Auth | `q, governorateId, radiusKm (1-50), minValidityDays, dosageForm, sort (distance\|expiry), lat, lng` | `200` `APPROVED` listings (never donor PII) |
| My Listings | `GET /listings/mine` | `MEMBER` | - | `200` donor's listings |
| Create Listing | `POST /listings` | `MEMBER` | `multipart/form-data` fields + 2-5 `images` | `201` listing (`PENDING_REVIEW` or `DRAFT`) |
| Listing Detail | `GET /listings/:id` | Optional Auth | - | `200` listing |
| Update / Withdraw / Resubmit | `PATCH /listings/:id` | `MEMBER` (owner) | `{ quantity?, batchNo?, status?: "WITHDRAWN", resubmit?: true }` | `200` listing |
| Add / Replace Images | `POST /listings/:id/images` | `MEMBER` (owner) | `multipart/form-data` `images`, `replace?`, `removeImages?`, `photoTypes?` | `201` listing |
| Listing Review History | `GET /reviews/:listingId/history` | Owner / Staff / Auditor | - | `200` review records + 5-point checklists |
| Create Request | `POST /requests` | `MEMBER` | `multipart/form-data` `{ listingId, quantity, partnerId }` + optional `prescription` | `201` request (`SUBMITTED`) |
| My Requests | `GET /requests?role=seeker\|donor` | `MEMBER` | `role` | `200` requests |
| Request Detail | `GET /requests/:id` | Seeker / Donor / Staff | - | `200` request + contextual `code` & signed `qr` |
| Private Prescription | `GET /requests/:id/prescription` | Seeker / Donor / Staff | - | `200` JPEG (`Cache-Control: private, no-store`) |
| Respond / Cancel | `PATCH /requests/:id` | `MEMBER` | `{ action: "ACCEPT"\|"DECLINE"\|"CANCEL", reason? }` | `200` request |
| Notifications | `GET /notifications`, `POST /notifications/read-all`, `PATCH /notifications/:id/read` | Authenticated | - | `200` / `204` |
| Report | `POST /reports` | Authenticated | `{ targetType, targetId, category, description }` | `201` report |
| Dev Demo Advance | `POST /demo/advance` | `MEMBER` (dev only) | - | `204` (never mounted in production) |

## 2. Endpoints — Staff Web Portal (`ADMIN`, `REVIEWER`, `PARTNER_STAFF`, `AUDITOR`)

| Feature | Method + Path | Authorized Roles | Notes |
|---|---|---|---|
| Review Queue | `GET /reviews/queue` | `REVIEWER`, `ADMIN` | SLA deadline + breach indicator |
| All Review History | `GET /reviews/history` | `REVIEWER`, `ADMIN`, `AUDITOR` | Persisted `reviews` rows & 5-point checklists |
| Review Decision | `PATCH /reviews/:listingId` | `REVIEWER`, `ADMIN` | `{ decision: APPROVE\|REJECT\|REQUEST_INFO, checklist, note }` (revalidates expiry/restricted/partner) |
| Partner Worklist | `GET /handovers/worklist` | `PARTNER_STAFF`, `ADMIN` | Pending drop-offs, pickups, uncollected disposition flags |
| Partner Profile | `GET/PATCH /partner/profile` | `PARTNER_STAFF` | Update own partner address, coordinates, workingHours |
| Handover Preview | `POST /handovers/:kind(drop\|collect)/preview` | `PARTNER_STAFF`, `ADMIN` | `{ code }` or `{ qr }` |
| Receive & Inspect | `POST /handovers/receive` | `PARTNER_STAFF`, `ADMIN` | 4-point inspection checklist `ACCEPTED` or `REJECTED` with note |
| Verify & Release | `POST /handovers/release` | `PARTNER_STAFF`, `ADMIN` | `{ code/qr, identityChecked?, prescriptionVerified? }` |
| Return / Disposition | `POST /handovers/:requestId/disposition` | `PARTNER_STAFF`, `ADMIN` | `{ action: RETURNED_TO_DONOR\|DISPOSED, note }` |
| Admin Dashboard | `GET /admin/dashboard` | `ADMIN` | Counts + live Observer status transition metrics |
| Business Params | `GET/PUT /admin/params` | `ADMIN` | Singleton `SystemConfiguration` parameters |
| User Management | `GET/POST /admin/users`, `PATCH /admin/users/:id/status` | `ADMIN` | Create staff/member; `ACTIVE`/`SUSPENDED`/`BLOCKED` with immediate session revocation |
| Partner Management | `GET/POST /admin/partners`, `PATCH /admin/partners/:id`, `POST /admin/partners/:id/verify-license` | `ADMIN` | Create partner + optional staff user; license verification required for active use |
| Categories & Catalog | `GET/POST /admin/categories`, `PATCH /admin/categories/:id`, `GET/POST /admin/catalog`, `PATCH /admin/catalog/:id` | `ADMIN` | Manages `MedicineCatalog` abstraction (restricted/Rx flags propagate) |
| Locations & Restricted | `POST /admin/governorates`, `PATCH /admin/governorates/:id`, `GET/POST/DELETE /admin/restricted` | `ADMIN` | Manages locations and restricted keyword list |
| Reports Moderation | `GET /admin/reports`, `PATCH /admin/reports/:id` | `ADMIN` | `RESOLVED` / `DISMISSED` with resolution note |
| Expiry Job | `POST /admin/jobs/expiry` | `ADMIN` | Runs FR-EXP-01/02, FR-REQ-03, FR-HND-05 immediately |
| Audit Trail | `GET /admin/audit` | `ADMIN`, `AUDITOR` | Append-only audit logs |
