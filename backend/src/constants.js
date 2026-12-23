export const POLICY_VERSION = '2026-12-v1';

export const DOSAGE_FORMS = ['tablet', 'capsule', 'syrup', 'injection', 'cream', 'drops', 'inhaler'];
export const STORAGE_CONDITIONS = ['room_temp', 'cool_dry', 'protected_light'];
export const PACK_STATUSES = ['sealed_original', 'sealed_blister'];
export const LANGUAGES = ['en', 'ar'];
export const PHOTO_TYPES = ['FRONT', 'EXPIRY', 'SEAL', 'OTHER'];
export const USER_STATUSES = ['ACTIVE', 'SUSPENDED', 'BLOCKED', 'DELETED'];
export const PARTNER_TYPES = ['PHARMACY', 'NGO'];
export const PARTNER_STATUSES = ['ACTIVE', 'INACTIVE'];
export const LICENSE_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED'];
export const DISPOSITION_ACTIONS = ['RETURNED_TO_DONOR', 'DISPOSED'];

export const ROLES = {
  MEMBER: 'MEMBER', // Donor + Seeker are the same account in the app
  REVIEWER: 'REVIEWER',
  PARTNER_STAFF: 'PARTNER_STAFF',
  ADMIN: 'ADMIN',
  AUDITOR: 'AUDITOR',
};

export const L = {
  DRAFT: 'DRAFT',
  PENDING_REVIEW: 'PENDING_REVIEW',
  INFO_REQUESTED: 'INFO_REQUESTED',
  APPROVED: 'APPROVED',
  RESERVED: 'RESERVED',
  RECEIVED_BY_PARTNER: 'RECEIVED_BY_PARTNER',
  COMPLETED: 'COMPLETED',
  REJECTED: 'REJECTED',
  WITHDRAWN: 'WITHDRAWN',
  EXPIRED: 'EXPIRED',
  UNPUBLISHED: 'UNPUBLISHED',
};

export const R = {
  SUBMITTED: 'SUBMITTED',
  ACCEPTED: 'ACCEPTED',
  AWAITING_DROPOFF: 'AWAITING_DROPOFF',
  READY_FOR_COLLECTION: 'READY_FOR_COLLECTION',
  COMPLETED: 'COMPLETED',
  DECLINED: 'DECLINED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
  REJECTED_AT_INSPECTION: 'REJECTED_AT_INSPECTION',
};

/** Requests that still count against the per-seeker limit (FR-REQ-05). */
export const ACTIVE_REQUEST = [R.SUBMITTED, R.ACCEPTED, R.AWAITING_DROPOFF, R.READY_FOR_COLLECTION];
/** Requests that reserve quantity on the listing (FR-REQ-04). */
export const RESERVING_REQUEST = [R.ACCEPTED, R.AWAITING_DROPOFF, R.READY_FOR_COLLECTION];
/** Requests whose quantity is permanently or temporarily taken from the listing. */
export const TAKING_REQUEST = [...RESERVING_REQUEST, R.COMPLETED];
/** Request statuses that are still waiting on a human (cancel-able by the seeker). */
export const CANCELLABLE_REQUEST = [R.SUBMITTED, R.ACCEPTED, R.AWAITING_DROPOFF];
/** Listing statuses a donor may still withdraw from (before handover). */
export const WITHDRAWABLE = [L.DRAFT, L.PENDING_REVIEW, L.INFO_REQUESTED, L.APPROVED, L.RESERVED];
/** Listing statuses where the donor may edit quantity / batch. */
export const EDITABLE = [L.DRAFT, L.PENDING_REVIEW, L.INFO_REQUESTED, L.APPROVED];

export const REVIEW_CHECKLIST_KEYS = [
  'medicineIdentity',
  'expiry',
  'packagingIntegrity',
  'storage',
  'notRestricted',
];
export const INSPECTION_CHECKLIST_KEYS = [
  'packagingIntact',
  'expiryVerified',
  'sealIntact',
  'matchesListing',
];

/** Defaults from SRS BR-06. Stored in business_params so admins can change them (FR-ADM-02). */
export const DEFAULT_PARAMS = {
  minValidityDays: 90,
  reviewSlaHours: 24,
  donorResponseHours: 48,
  holdingDays: 7,
  maxActiveRequests: 3,
  codeValidityDays: 7,
};

export const PARAM_LIMITS = {
  minValidityDays: [1, 730],
  reviewSlaHours: [1, 240],
  donorResponseHours: [1, 240],
  holdingDays: [1, 60],
  maxActiveRequests: [1, 20],
  codeValidityDays: [1, 60],
};

export const MAX_PHOTOS = 5;
export const MIN_PHOTOS = 2;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
