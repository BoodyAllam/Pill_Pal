# PillPal — Updated UML Diagrams & Design Patterns Documentation

## 1. Domain Scope & Conflicting Diagram Resolution
- **Academic Baseline**: Free medicine donation and redistribution platform through licensed pharmacy / NGO partners (aligned across `API_CONTRACT.md`, `PillPal Use Case Diagram.png`, `PillPal Class Diagram.png`, `pillpall erd.png`, `PillPal SQLite schema.sql`, `WhatsApp Image 2026-12-19 at 6.07.18 PM.jpeg`, `backend/`, `mobile/`, and `portal/`).
- **Unconfirmed / Excluded Scope**: `docs/team-artifacts/diagram .png` depicts a commercial purchase workflow with `Payment Gateway` and `Delivery Service`. Because free-only medicine sharing without monetary transactions is the core safety and policy rule across the SRS, mobile UI, and API contract, commercial purchase, payment, and courier delivery remain explicitly **unconfirmed and unimplemented** unless approved by the project supervisor.

## 2. Three Mandatory Design Patterns (GoF / Course Reference)

### A. Singleton Pattern (Creational) — `SystemConfiguration`
- **Source**: `backend/src/patterns/system-configuration.js`
- **Participants**: `SystemConfiguration` (`#instance`, `getInstance()`, private constructor guard `SINGLETON_KEY`), consumed by `ListingService`, `RequestService`, `ReviewService`, `ExpirationJob`, and updated by `ADMIN` via `PUT /api/v1/admin/params`.
- **Behavior**: Provides a single authoritative configuration access point for `minValidityDays`, `reviewSlaHours`, `donorResponseHours`, `holdingDays`, `maxActiveRequests`, and `codeValidityDays`, backed by `business_params` and immediately effective with audit logging and Observer event emission.

### B. Abstraction-Occurrence Pattern (Structural) — `MedicineCatalog` & `MedicineListingOccurrence`
- **Source**: `backend/src/patterns/abstraction-occurrence.js`
- **Participants**:
  - `MedicineCatalog` (Abstraction): stores shared bilingual names (`nameEn`, `nameAr`), `activeIngredient`, `strength`, `dosageForm`, `categoryId`, `rxRequired`, `restricted`, `restrictionReason`, `active`.
  - `MedicineListingOccurrence` (Occurrence): stores pack-specific `quantity`, `expiryDate`, `batchNo`, `storageCondition`, `packStatus`, `area`, `status`, holding a reference (`catalogId`) to `MedicineCatalog`.
- **Behavior**: Avoids duplicating shared medicine metadata and propagates catalog-level restriction / Rx rules immediately to listing creation (`createListing`) and reviewer approval (`reviewListing`).

### C. Observer Pattern (Behavioral) — `StatusSubject` / `StatusEventBus`
- **Source**: `backend/src/patterns/status-observer.js`
- **Participants**:
  - `StatusSubject` / `StatusEventBus`: manages `attach()`, `detach()`, and `notifyObservers(event)` across `LISTING`, `REQUEST`, `HANDOVER`, and `PARAMS` state changes.
  - Concrete Observers: `NotificationObserver`, `AuditLogObserver`, and `DashboardMetricsObserver` (`dashboard.observerMetrics`).

## 3. Updated Class & Component Architecture

```mermaid
classDiagram
    class SystemConfiguration {
      -SystemConfiguration instance$
      -lastUpdatedAt: String
      +getInstance() SystemConfiguration$
      +getParameters(repo) Object
      +updateParameter(ctx, admin, patch) Object
    }
    class MedicineCatalog {
      +id: String
      +nameEn: String
      +nameAr: String
      +activeIngredient: String
      +strength: String
      +dosageForm: String
      +categoryId: Integer
      +rxRequired: Boolean
      +restricted: Boolean
      +matchesRestrictedTerms(terms) Boolean
    }
    class MedicineListingOccurrence {
      +listing: Listing
      +catalog: MedicineCatalog
      +sharedIdentity() Object
      +isRestricted(terms) Boolean
    }
    class StatusSubject {
      -observers: Set
      +attach(observer)
      +detach(observer)
      +notifyObservers(event)
    }
    class StatusEventBus {
      +metrics: DashboardMetricsObserver
      +getInstance() StatusEventBus$
    }
    class NotificationObserver
    class AuditLogObserver
    class DashboardMetricsObserver

    MedicineCatalog "1" <-- "0..*" MedicineListingOccurrence : abstraction-occurrence
    StatusSubject <|-- StatusEventBus
    StatusSubject o-- NotificationObserver
    StatusSubject o-- AuditLogObserver
    StatusSubject o-- DashboardMetricsObserver
```

## 4. End-to-End Donation & Handover Lifecycle

```mermaid
flowchart LR
    A[Member Registers & Verifies OTP] --> B[Create Listing + 2-5 Photos + Declaration]
    B --> C[Reviewer 5-Point Checklist]
    C -->|INFO_REQUESTED| B
    C -->|REJECTED| R1[Closed Rejected]
    C -->|APPROVED| D[Visible in Search - Excludes Donor PII]
    D --> E[Seeker Requests + Rx if Required]
    E -->|48h Timeout| X1[EXPIRED]
    E -->|Donor DECLINES / Seeker CANCELS| X2[Cancelled / Declined]
    E -->|Donor ACCEPTS| F[Stock Reserved + DROP & COLLECT Signed QR]
    F --> G[Partner Drop-off & 4-Point Inspection]
    G -->|REJECTED_AT_INSPECTION| R2[Rejected at Inspection]
    G -->|ACCEPTED -> READY_FOR_COLLECTION| H[Seeker Pickup: Verify QR + ID + Rx]
    H -->|Holding Expired -> Disposition| D1[RETURNED_TO_DONOR / DISPOSED]
    H -->|RELEASED| I[COMPLETED + Notifications + Audit Trail]
```
