# Repository interface (the seam between the API and the database)

All business rules live in `src/services/*`. Services never touch storage directly: they call
`ctx.repo.<method>()`. `memory-repo.js` implements this interface in memory (dev/tests/demo).
**The database team implements the same methods against `schema.sql`** (e.g. `src/db/pg-repo.js`
using `pg`), then selects it in `src/server.js`. No service or route needs to change.

## Rules every implementation must follow

1. **Records use camelCase** (`donorId`, `expiryDate`). Map to snake_case columns inside the repo.
2. **Dates**: timestamps are ISO-8601 UTC strings (`2026-12-10T10:00:00.000Z`); `expiryDate` and
   `licenseExpiry` are `YYYY-MM-DD` strings. Never return JS `Date` objects.
3. **Return copies / `null` when not found.** `get*`/`update*` return the record or `null`.
4. **`tx(fn)`** runs `fn(repo)` as ONE atomic unit and returns its result:
   - Postgres: `BEGIN` ... `COMMIT`, `ROLLBACK` on throw.
   - Concurrent requests for the same listing must not over-allocate (FR-REQ-04): lock the listing
     row (`SELECT ... FOR UPDATE`) at the start of any unit that reads availability then writes.
   - Nested `tx` calls must join the outer transaction (the memory repo uses AsyncLocalStorage).
   - **Important:** the memory repo has no rollback. Services validate first, then write.
     A SQL repo will roll back automatically, which is stricter and fine.
5. Statuses are the exact enums in `src/constants.js` and `schema.sql` CHECK constraints.

## Methods

| Area | Methods |
|---|---|
| Unit of work | `tx(fn)` |
| Reference | `listGovernorates()`, `getGovernorate(id)`, `updateGovernorate(id, patch)`, `listCategories()`, `getCategory(id)`, `updateCategory(id, patch)`, `listPartners()`, `getPartner(id)`, `updatePartner(id, patch)`, `listCatalog()`, `getCatalogItem(id)`, `updateCatalogItem(id, patch)`, `listRestrictedTerms()`, `addRestrictedTerm(term)`, `removeRestrictedTerm(term)`, `getParams()`, `setParams(patch)` + seeding/create helpers `putGovernorate/putCategory/putPartner/putCatalogItem` |
| Users | `insertUser(u)`, `getUser(id)`, `findUserByMobile(m)`, `findUserByEmail(e)`, `updateUser(id, patch)`, `listUsers({role?, status?})` |
| OTP / tokens | `getOtp(key)`, `putOtp(rec)` (upsert), `deleteOtp(key)`, `insertRefresh(rec)`, `getRefreshByHash(hash)`, `revokeRefresh(id, at)`, `revokeAllRefresh(userId, at)` |
| Listings | `insertListing`, `getListing`, `updateListing(id, patch)`, `findListings({status?, donorId?, ids?})` |
| Reviews | `insertReview(r)`, `listReviews({listingId?, reviewerId?})` |
| Images | `insertImage`, `getImage`, `listImages(listingId)`, `deleteImage(id)` |
| Requests | `insertRequest`, `getRequest`, `updateRequest(id, patch)`, `findRequests({seekerId?, listingId?, listingIds?, status?, partnerId?, respondByBefore?})` |
| Handovers | `insertHandover`, `getHandover(requestId)`, `updateHandover(requestId, patch)`, `findHandoverByCode(code)` -> `{handover, kind: 'DROP'\|'COLLECT'}` or `null` |
| Notifications | `insertNotification`, `getNotification`, `listNotifications(userId, {unreadOnly, limit})` (newest first), `updateNotification`, `markAllNotificationsRead(userId, at)`, `getPrefs(userId)`, `setPrefs(userId, prefs)` |
| Reports / devices | `insertReport`, `getReport(id)`, `updateReport(id, patch)`, `listReports()`, `upsertDevice({userId, token, platform, updatedAt})`, `listDevices(userId)`, `removeDevice(userId, token)` |
| Audit (append-only) | `insertAudit(a)`, `listAudit({limit, action, objectId})` (newest first) |

## Performance notes for the SQL implementation

- `findListings({status:['APPROVED']})` is the search source. Add indexes (in `schema.sql`) and
  consider `pg_trgm` for fuzzy name matching (FR-SRC-01). Today fuzzy matching runs in Node.
- The search service computes availability per listing from `findRequests({listingId})`.
  In SQL, replace with one aggregate query.
- The dashboard reads `findListings({})` and `findRequests({})`; replace with `COUNT ... GROUP BY`.
- OTP challenges and rate limits are good candidates for Redis if you add it.

## Record shapes (camelCase)

`user`: id, name, mobile, email, passwordHash, role, governorateId, area, language,
verificationLevel, status, blockReason, partnerId, policyVersion, policyAcceptedAt, createdAt

`listing`: id, donorId, catalogId, nameEn, nameAr, activeIngredient, strength, dosageForm,
quantity, expiryDate, batchNo, storageCondition, packStatus, governorateId, area, lat, lng,
partnerId, rxRequired, status, reviewerId, reviewNote, reviewedAt, submittedAt, declaredAt,
createdAt, updatedAt

`request`: id, listingId, seekerId, quantity, partnerId, prescriptionUri, status, respondBy,
cancelReason, cancelledBy, createdAt, updatedAt

`handover`: requestId, dropoffCode, collectionCode, codesExpireAt, dropoffUsedAt,
collectionUsedAt, inspectionResult, inspectionChecklist, inspectionNote, receivedStaffId,
receivedAt, releasedStaffId, releasedAt, needsDisposition, disposition

Columns map 1:1 to `schema.sql`.
