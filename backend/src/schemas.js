import { z } from 'zod';
import {
  DISPOSITION_ACTIONS, DOSAGE_FORMS, LANGUAGES, PACK_STATUSES, PARTNER_STATUSES, PARTNER_TYPES, PHOTO_TYPES, ROLES, STORAGE_CONDITIONS,
} from './constants.js';

const bool = z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]);
const int = z.coerce.number().int();
const photoTypesField = z
  .union([
    z.array(z.enum(PHOTO_TYPES)),
    z.string().transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean)).pipe(z.array(z.enum(PHOTO_TYPES))),
  ])
  .optional();
const stringListField = z
  .union([
    z.array(z.string().trim().min(1).max(300)),
    z.string().transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean)).pipe(z.array(z.string().min(1).max(300))),
  ])
  .optional();

export const schemas = {
  register: z.object({
    name: z.string().trim().min(2).max(100),
    mobile: z.string().trim(),
    password: z.string().max(72),
    governorateId: int,
    acceptedPolicyVersion: z.string(),
  }),
  verifyOtp: z.object({ mobile: z.string().trim(), code: z.string().regex(/^\d{6}$/, 'Code must be 6 digits') }),
  mobileOnly: z.object({ mobile: z.string().trim() }),
  login: z.object({ identifier: z.string().trim().min(3), password: z.string().min(1).max(72) }),
  refresh: z.object({ refreshToken: z.string().min(10) }),
  resetPassword: z.object({
    mobile: z.string().trim(),
    code: z.string().regex(/^\d{6}$/, 'Code must be 6 digits'),
    newPassword: z.string().max(72),
  }),
  updateMe: z.object({
    name: z.string().trim().min(2).max(100).optional(),
    email: z.string().trim().max(150).nullable().optional(),
    governorateId: int.optional(),
    area: z.string().trim().max(100).nullable().optional(),
    language: z.enum(LANGUAGES).optional(),
  }).strict(),
  changePassword: z.object({ currentPassword: z.string().max(72), newPassword: z.string().max(72) }),
  prefs: z.object({ push: z.boolean().optional(), sms: z.boolean().optional(), email: z.boolean().optional() }).strict(),
  device: z.object({ fcmToken: z.string().min(5).max(500), platform: z.enum(['android', 'ios', 'web']) }),
  report: z.object({
    targetType: z.enum(['LISTING', 'USER', 'REQUEST']),
    targetId: z.string().min(1),
    category: z.string().min(1).max(60),
    description: z.string().trim().min(5).max(1000),
  }),

  // Accepts JSON or multipart (everything arrives as strings there, hence the coercion).
  createListing: z.object({
    catalogId: z.string().optional(),
    nameEn: z.string().trim().max(150).optional(),
    nameAr: z.string().trim().max(150).optional(),
    activeIngredient: z.string().trim().max(150).optional(),
    strength: z.string().trim().max(50).optional(),
    dosageForm: z.enum(DOSAGE_FORMS).optional(),
    quantity: int.min(1).max(10000),
    expiryDate: z.string(),
    batchNo: z.string().trim().max(50).optional(),
    storageCondition: z.enum(STORAGE_CONDITIONS),
    packStatus: z.enum(PACK_STATUSES),
    governorateId: int,
    area: z.string().trim().min(2).max(100),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    partnerId: z.string(),
    rxRequired: bool.optional(),
    declaration: bool,
    photoTypes: photoTypesField,
  }),
  addImages: z.object({
    photoTypes: photoTypesField,
    replace: bool.optional(),
    removeImages: stringListField,
  }),
  updateListing: z.object({
    quantity: int.min(1).max(10000).optional(),
    batchNo: z.string().trim().max(50).nullable().optional(),
    status: z.literal('WITHDRAWN').optional(),
    resubmit: bool.optional(),
  }).strict(),
  search: z.object({
    q: z.string().trim().max(100).optional(),
    governorateId: int.optional(),
    radiusKm: z.coerce.number().min(1).max(50).optional(),
    minValidityDays: int.min(0).max(1000).optional(),
    dosageForm: z.enum(DOSAGE_FORMS).optional(),
    sort: z.enum(['distance', 'expiry']).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
  }),

  createRequest: z.object({ listingId: z.string(), quantity: int.min(1), partnerId: z.string() }),
  respondRequest: z.object({
    action: z.enum(['ACCEPT', 'DECLINE', 'CANCEL']),
    reason: z.enum(['reason_changed_mind', 'reason_found_other', 'reason_cant_reach', 'reason_other']).optional(),
  }),
  listRequests: z.object({ role: z.enum(['seeker', 'donor']).default('seeker') }),

  review: z.object({
    decision: z.enum(['APPROVE', 'REJECT', 'REQUEST_INFO']),
    checklist: z.record(z.string(), z.boolean()).optional(),
    note: z.string().trim().max(500).optional(),
  }),
  handoverCode: z.object({ code: z.string().trim().min(4).max(20).optional(), qr: z.string().max(300).optional() })
    .refine((v) => v.code || v.qr, 'code or qr is required'),
  release: z.object({
    code: z.string().trim().min(4).max(20).optional(),
    qr: z.string().max(300).optional(),
    identityChecked: z.boolean().optional(),
    prescriptionVerified: z.boolean().optional(),
  }).refine((v) => v.code || v.qr, 'code or qr is required'),
  disposition: z.object({
    action: z.enum(DISPOSITION_ACTIONS),
    note: z.string().trim().min(3).max(500),
  }),
  receive: z.object({
    code: z.string().trim().min(4).max(20).optional(),
    qr: z.string().max(300).optional(),
    result: z.enum(['ACCEPTED', 'REJECTED']),
    checklist: z.record(z.string(), z.boolean()).optional(),
    note: z.string().trim().max(500).optional(),
  }).refine((v) => v.code || v.qr, 'code or qr is required'),
  params: z.object({
    minValidityDays: int.optional(),
    reviewSlaHours: int.optional(),
    donorResponseHours: int.optional(),
    holdingDays: int.optional(),
    maxActiveRequests: int.optional(),
    codeValidityDays: int.optional(),
  }).strict(),
  term: z.object({ term: z.string().trim().min(2).max(100) }),
  auditQuery: z.object({
    limit: int.min(1).max(500).optional(),
    action: z.string().optional(),
    objectId: z.string().optional(),
  }),
  adminUsersQuery: z.object({
    role: z.enum([ROLES.MEMBER, ROLES.REVIEWER, ROLES.PARTNER_STAFF, ROLES.ADMIN, ROLES.AUDITOR]).optional(),
    status: z.enum(['ACTIVE', 'SUSPENDED', 'BLOCKED', 'DELETED']).optional(),
    q: z.string().trim().max(100).optional(),
  }),
  adminCreateUser: z.object({
    name: z.string().trim().min(2).max(100),
    mobile: z.string().trim(),
    email: z.string().trim().email().nullable().optional(),
    password: z.string().max(72),
    role: z.enum([ROLES.MEMBER, ROLES.REVIEWER, ROLES.PARTNER_STAFF, ROLES.ADMIN, ROLES.AUDITOR]),
    governorateId: int.optional(),
    area: z.string().trim().max(100).nullable().optional(),
    partnerId: z.string().trim().nullable().optional(),
  }),
  userStatusUpdate: z.object({
    status: z.enum(['ACTIVE', 'SUSPENDED', 'BLOCKED']),
    reason: z.string().trim().max(300).nullable().optional(),
  }),
  createPartner: z.object({
    id: z.string().trim().min(2).max(40).regex(/^[a-zA-Z0-9_-]+$/).optional(),
    type: z.enum(PARTNER_TYPES),
    nameEn: z.string().trim().min(2).max(150),
    nameAr: z.string().trim().min(2).max(150),
    addressEn: z.string().trim().min(3).max(250),
    addressAr: z.string().trim().min(3).max(250),
    governorateId: int,
    licenseNo: z.string().trim().min(2).max(60),
    licenseExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    workingHours: z.string().trim().min(3).max(100),
    status: z.enum(PARTNER_STATUSES).optional(),
    verifyLicense: z.boolean().optional(),
    licenseNote: z.string().trim().max(300).optional(),
    staffAccount: z.object({
      name: z.string().trim().min(2).max(100),
      mobile: z.string().trim(),
      email: z.string().trim().email().nullable().optional(),
      password: z.string().max(72),
    }).optional(),
  }),
  updatePartner: z.object({
    type: z.enum(PARTNER_TYPES).optional(),
    nameEn: z.string().trim().min(2).max(150).optional(),
    nameAr: z.string().trim().min(2).max(150).optional(),
    addressEn: z.string().trim().min(3).max(250).optional(),
    addressAr: z.string().trim().min(3).max(250).optional(),
    governorateId: int.optional(),
    licenseNo: z.string().trim().min(2).max(60).optional(),
    licenseExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    workingHours: z.string().trim().min(3).max(100).optional(),
    status: z.enum(PARTNER_STATUSES).optional(),
  }).strict(),
  verifyPartnerLicense: z.object({
    decision: z.enum(['VERIFIED', 'REJECTED']),
    licenseNo: z.string().trim().min(2).max(60).optional(),
    licenseExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    note: z.string().trim().max(300).optional(),
  }),
  partnerSelfUpdate: z.object({
    addressEn: z.string().trim().min(3).max(250).optional(),
    addressAr: z.string().trim().min(3).max(250).optional(),
    workingHours: z.string().trim().min(3).max(100).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
  }).strict(),
  category: z.object({
    id: int.min(1).max(999).optional(),
    nameEn: z.string().trim().min(2).max(100),
    nameAr: z.string().trim().min(2).max(100),
  }),
  categoryUpdate: z.object({
    nameEn: z.string().trim().min(2).max(100).optional(),
    nameAr: z.string().trim().min(2).max(100).optional(),
  }).strict(),
  catalogCreate: z.object({
    id: z.string().trim().min(2).max(40).regex(/^[a-zA-Z0-9_-]+$/).optional(),
    nameEn: z.string().trim().min(2).max(120),
    nameAr: z.string().trim().min(2).max(120),
    activeIngredient: z.string().trim().min(2).max(120),
    strength: z.string().trim().min(1).max(60),
    dosageForm: z.enum(DOSAGE_FORMS),
    categoryId: int.nullable().optional(),
    rxRequired: z.boolean().optional(),
    restricted: z.boolean().optional(),
    restrictionReason: z.string().trim().max(300).nullable().optional(),
    active: z.boolean().optional(),
  }),
  catalogUpdate: z.object({
    nameEn: z.string().trim().min(2).max(120).optional(),
    nameAr: z.string().trim().min(2).max(120).optional(),
    activeIngredient: z.string().trim().min(2).max(120).optional(),
    strength: z.string().trim().min(1).max(60).optional(),
    dosageForm: z.enum(DOSAGE_FORMS).optional(),
    categoryId: int.nullable().optional(),
    rxRequired: z.boolean().optional(),
    restricted: z.boolean().optional(),
    restrictionReason: z.string().trim().max(300).nullable().optional(),
    active: z.boolean().optional(),
  }).strict(),
  governorateCreate: z.object({
    id: int.min(1).max(999).optional(),
    nameEn: z.string().trim().min(2).max(100),
    nameAr: z.string().trim().min(2).max(100),
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180),
  }),
  governorateUpdate: z.object({
    nameEn: z.string().trim().min(2).max(100).optional(),
    nameAr: z.string().trim().min(2).max(100).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
  }).strict(),
  reportResolution: z.object({
    status: z.enum(['RESOLVED', 'DISMISSED']),
    resolutionNote: z.string().trim().min(3).max(500),
  }),
};
