import '../core/data.dart';
import '../core/models.dart';
import 'api_client.dart';

Governorate governorateFromJson(Map<String, dynamic> j) => Governorate(
      '${j['nameEn']}',
      '${j['nameAr']}',
      id: (j['id'] as num).toInt(),
    );

MedicineCategory categoryFromJson(Map<String, dynamic> j) => MedicineCategory(
      id: (j['id'] as num).toInt(),
      nameEn: '${j['nameEn']}',
      nameAr: '${j['nameAr']}',
    );

CatalogItem catalogFromJson(Map<String, dynamic> j) => CatalogItem(
      id: j['id'] as String?,
      nameEn: '${j['nameEn']}',
      nameAr: '${j['nameAr']}',
      ingredient: '${j['activeIngredient'] ?? ''}',
      strength: '${j['strength'] ?? ''}',
      form: '${j['dosageForm'] ?? 'tablet'}',
      categoryId: (j['categoryId'] as num?)?.toInt(),
      rx: j['rxRequired'] == true,
    );

Governorate governorateById(Object? id, [List<Governorate> govs = kGovernorates]) {
  final n = id is num ? id.toInt() : int.tryParse('$id') ?? 1;
  for (final g in govs) {
    if (g.id == n) return g;
  }
  final list = govs.isNotEmpty ? govs : kGovernorates;
  final i = (n - 1).clamp(0, list.length - 1);
  return list[i];
}

int governorateIdOf(Governorate g, [List<Governorate> govs = kGovernorates]) {
  if (g.id != null) return g.id!;
  final idx = govs.indexOf(g);
  if (idx >= 0) return govs[idx].id ?? (idx + 1);
  final fallback = kGovernorates.indexOf(g);
  return fallback >= 0 ? fallback + 1 : 1;
}

DateTime _date(Object? v) => DateTime.parse('$v').toLocal();

Partner partnerFromJson(Map<String, dynamic> j) => Partner(
      id: j['id'] as String,
      nameEn: '${j['nameEn']}',
      nameAr: '${j['nameAr']}',
      addressEn: '${j['addressEn']}',
      addressAr: '${j['addressAr']}',
      hours: '${j['workingHours'] ?? ''}',
    );

ListingStatus listingStatusFromApi(String s) => switch (s) {
      'DRAFT' => ListingStatus.draft,
      'PENDING_REVIEW' => ListingStatus.pendingReview,
      'INFO_REQUESTED' => ListingStatus.infoRequested,
      'APPROVED' => ListingStatus.approved,
      'RESERVED' => ListingStatus.reserved,
      'RECEIVED_BY_PARTNER' => ListingStatus.receivedByPartner,
      'COMPLETED' => ListingStatus.completed,
      'REJECTED' => ListingStatus.rejected,
      'WITHDRAWN' => ListingStatus.withdrawn,
      'EXPIRED' => ListingStatus.expired,
      'UNPUBLISHED' => ListingStatus.unpublished,
      _ => ListingStatus.pendingReview,
    };

RequestStatus requestStatusFromApi(String s) => switch (s) {
      'SUBMITTED' => RequestStatus.submitted,
      'ACCEPTED' => RequestStatus.accepted,
      'AWAITING_DROPOFF' => RequestStatus.awaitingDropoff,
      'READY_FOR_COLLECTION' => RequestStatus.readyForCollection,
      'COMPLETED' => RequestStatus.completed,
      'DECLINED' => RequestStatus.declined,
      'EXPIRED' => RequestStatus.expired,
      'CANCELLED' => RequestStatus.cancelled,
      'REJECTED_AT_INSPECTION' => RequestStatus.rejectedAtInspection,
      _ => RequestStatus.submitted,
    };

Listing listingFromJson(
  Map<String, dynamic> j,
  ApiClient api, {
  List<Governorate> govs = kGovernorates,
  List<Partner> partners = kPartners,
}) {
  final fallbackPartner = partners.isNotEmpty ? partners.first : kPartners.first;
  final partner = j['partner'] is Map<String, dynamic>
      ? partnerFromJson(j['partner'] as Map<String, dynamic>)
      : fallbackPartner;
  return Listing(
    id: j['id'] as String,
    nameEn: '${j['nameEn']}',
    nameAr: '${j['nameAr']}',
    ingredient: '${j['activeIngredient'] ?? ''}',
    strength: '${j['strength'] ?? ''}',
    form: '${j['dosageForm'] ?? 'tablet'}',
    quantity: (j['quantity'] as num).toInt(),
    expiry: _date(j['expiryDate']),
    batch: j['batchNo'] as String?,
    storage: '${j['storageCondition'] ?? 'room_temp'}',
    pack: '${j['packStatus'] ?? 'sealed_original'}',
    governorate: governorateById(j['governorateId'], govs),
    area: '${j['area'] ?? ''}',
    distanceKm: (j['distanceKm'] as num?)?.toDouble() ?? 0,
    status: listingStatusFromApi('${j['status']}'),
    partner: partner,
    mine: j['mine'] == true,
    imageUrls: [
      for (final u in (j['images'] as List? ?? const [])) api.absoluteUrl('$u'),
    ],
    rxRequired: j['rxRequired'] == true,
    reviewNote: j['reviewNote'] as String?,
  );
}

Listing listingSummaryFromJson(
  Map<String, dynamic> j,
  Partner partner, {
  required bool mine,
  List<Governorate> govs = kGovernorates,
}) {
  return Listing(
    id: j['id'] as String,
    nameEn: '${j['nameEn']}',
    nameAr: '${j['nameAr']}',
    ingredient: '',
    strength: '${j['strength'] ?? ''}',
    form: '${j['dosageForm'] ?? 'tablet'}',
    quantity: 0,
    expiry: _date(j['expiryDate']),
    storage: 'room_temp',
    pack: 'sealed_original',
    governorate: governorateById(j['governorateId'], govs),
    area: '${j['area'] ?? ''}',
    distanceKm: 0,
    status: ListingStatus.approved,
    partner: partner,
    mine: mine,
    rxRequired: j['rxRequired'] == true,
  );
}

MedRequest requestFromJson(
  Map<String, dynamic> j, {
  Listing? full,
  List<Governorate> govs = kGovernorates,
  List<Partner> partners = kPartners,
}) {
  final fallbackPartner = partners.isNotEmpty ? partners.first : kPartners.first;
  final partner = j['partner'] is Map<String, dynamic>
      ? partnerFromJson(j['partner'] as Map<String, dynamic>)
      : fallbackPartner;
  final incoming = j['incoming'] == true;
  return MedRequest(
    id: j['id'] as String,
    listing: full ??
        listingSummaryFromJson(
          j['listing'] as Map<String, dynamic>,
          partner,
          mine: incoming,
          govs: govs,
        ),
    quantity: (j['quantity'] as num).toInt(),
    partner: partner,
    status: requestStatusFromApi('${j['status']}'),
    createdAt: _date(j['createdAt']),
    incoming: incoming,
    otherParty: '${j['otherParty'] ?? ''}',
    code: j['code'] as String?,
    qr: j['qr'] as String?,
    respondByAt: j['respondBy'] == null ? null : _date(j['respondBy']),
    codeExpiresAt:
        j['codeExpiresAt'] == null ? null : _date(j['codeExpiresAt']),
    hasPrescription: j['hasPrescription'] == true,
    cancelReason: j['cancelReason'] as String?,
  );
}

AppNotification notificationFromJson(Map<String, dynamic> j) => AppNotification(
      id: j['id'] as String,
      en: '${j['en']}',
      ar: '${j['ar']}',
      time: _date(j['createdAt']),
      read: j['read'] == true,
      mandatory: j['mandatory'] == true,
    );

UserProfile userFromJson(
  Map<String, dynamic> j, {
  List<Governorate> govs = kGovernorates,
}) =>
    UserProfile(
      name: '${j['name']}',
      mobile: '${j['mobile']}',
      email: j['email'] as String?,
      governorate: governorateById(j['governorateId'], govs),
    );

ReviewRecord reviewRecordFromJson(Map<String, dynamic> j) => ReviewRecord(
      id: '${j['id']}',
      decision: '${j['decision']}',
      reviewerName: '${j['reviewerName'] ?? 'Reviewer'}',
      createdAt: _date(j['createdAt']),
      note: j['note'] as String?,
    );
