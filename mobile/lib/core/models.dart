import 'dart:typed_data';

/// Status lifecycles taken from SRS section 4.1.
enum ListingStatus {
  draft,
  pendingReview,
  infoRequested,
  approved,
  reserved,
  receivedByPartner,
  completed,
  rejected,
  withdrawn,
  expired,
  unpublished,
}

enum RequestStatus {
  submitted,
  accepted,
  awaitingDropoff,
  readyForCollection,
  completed,
  declined,
  expired,
  cancelled,
  rejectedAtInspection,
}

class Governorate {
  const Governorate(this.en, this.ar, {this.id});
  final int? id;
  final String en;
  final String ar;
  String label(bool isAr) => isAr ? ar : en;

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is Governorate &&
          runtimeType == other.runtimeType &&
          (id != null && other.id != null ? id == other.id : en == other.en && ar == other.ar);

  @override
  int get hashCode => id?.hashCode ?? Object.hash(en, ar);
}

class MedicineCategory {
  const MedicineCategory({
    required this.id,
    required this.nameEn,
    required this.nameAr,
  });

  final int id;
  final String nameEn;
  final String nameAr;
  String label(bool isAr) => isAr ? nameAr : nameEn;

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is MedicineCategory &&
          runtimeType == other.runtimeType &&
          id == other.id;

  @override
  int get hashCode => id.hashCode;
}

class Partner {
  const Partner({
    required this.id,
    required this.nameEn,
    required this.nameAr,
    required this.addressEn,
    required this.addressAr,
    required this.hours,
  });

  final String id;
  final String nameEn;
  final String nameAr;
  final String addressEn;
  final String addressAr;
  final String hours;

  String name(bool isAr) => isAr ? nameAr : nameEn;
  String address(bool isAr) => isAr ? addressAr : addressEn;

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is Partner &&
          runtimeType == other.runtimeType &&
          id == other.id;

  @override
  int get hashCode => id.hashCode;
}

class CatalogItem {
  const CatalogItem({
    this.id,
    required this.nameEn,
    required this.nameAr,
    required this.ingredient,
    required this.strength,
    required this.form,
    this.categoryId,
    this.rx = false,
  });

  /// Catalogue id on the server (c1..c10). Sent as `catalogId` when listing.
  final String? id;
  final String nameEn;
  final String nameAr;
  final String ingredient;
  final String strength;
  final String form;
  final int? categoryId;
  final bool rx;

  String name(bool isAr) => isAr ? nameAr : nameEn;

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is CatalogItem &&
          runtimeType == other.runtimeType &&
          (id != null && other.id != null
              ? id == other.id
              : nameEn == other.nameEn &&
                  nameAr == other.nameAr &&
                  strength == other.strength &&
                  form == other.form);

  @override
  int get hashCode => id?.hashCode ?? Object.hash(nameEn, nameAr, strength, form);
}

class ReviewRecord {
  const ReviewRecord({
    required this.id,
    required this.decision,
    required this.reviewerName,
    required this.createdAt,
    this.note,
  });

  final String id;
  final String decision;
  final String reviewerName;
  final DateTime createdAt;
  final String? note;
}

class Listing {
  Listing({
    required this.id,
    required this.nameEn,
    required this.nameAr,
    required this.ingredient,
    required this.strength,
    required this.form,
    required this.quantity,
    required this.expiry,
    this.batch,
    required this.storage,
    required this.pack,
    required this.governorate,
    required this.area,
    required this.distanceKm,
    required this.status,
    required this.partner,
    this.mine = false,
    List<Uint8List>? images,
    this.imageUrls = const [],
    this.rxRequired = false,
    this.reviewNote,
    this.partial = false,
  }) : images = images ?? <Uint8List>[];

  final String id;
  String nameEn;
  String nameAr;
  String ingredient;
  String strength;
  String form;
  int quantity;
  DateTime expiry;
  String? batch;
  String storage;
  String pack;
  Governorate governorate;
  String area;
  double distanceKm;
  ListingStatus status;
  Partner partner;
  final bool mine;

  /// Photos picked on this device (mock mode / just uploaded).
  final List<Uint8List> images;

  /// Photos served by the API (absolute URLs).
  final List<String> imageUrls;
  bool rxRequired;
  String? reviewNote;

  /// true when built from a request's short listing summary: some fields
  /// (ingredient, storage, ...) are unknown, so the details page is hidden.
  final bool partial;

  bool get hasPhotos => images.isNotEmpty || imageUrls.isNotEmpty;

  String name(bool isAr) => isAr ? nameAr : nameEn;

  int get daysLeft => expiry.difference(DateTime.now()).inDays;

  bool get canWithdraw =>
      status == ListingStatus.pendingReview ||
      status == ListingStatus.infoRequested ||
      status == ListingStatus.approved ||
      status == ListingStatus.reserved;

  bool get canEdit =>
      status == ListingStatus.pendingReview ||
      status == ListingStatus.infoRequested;
}

class MedRequest {
  MedRequest({
    required this.id,
    required this.listing,
    required this.quantity,
    required this.partner,
    required this.status,
    required this.createdAt,
    required this.incoming,
    required this.otherParty,
    this.code,
    this.qr,
    this.respondByAt,
    this.codeExpiresAt,
    this.hasPrescription = false,
    this.cancelReason,
  });

  final String id;
  final Listing listing;
  final int quantity;
  final Partner partner;
  RequestStatus status;
  final DateTime createdAt;

  /// true: someone requested MY listing (donor view).
  /// false: I requested someone else's listing (seeker view).
  final bool incoming;
  final String otherParty;

  /// Handover code. The API only returns it to the right person at the right
  /// step (donor while awaiting drop-off, seeker when ready for collection).
  final String? code;

  /// Signed QR payload from the API. Mock mode builds its own.
  final String? qr;
  final DateTime? respondByAt;
  final DateTime? codeExpiresAt;
  final bool hasPrescription;
  String? cancelReason;

  /// Donor must answer within 48 hours (BR-06).
  DateTime get respondBy =>
      respondByAt ?? createdAt.add(const Duration(hours: 48));

  /// Drop-off / collection codes live for 7 days (FR-HND-01).
  DateTime get codeExpiry =>
      codeExpiresAt ?? createdAt.add(const Duration(days: 7));

  /// Still waiting on people, before the medicine reaches the partner.
  bool get canCancel =>
      status == RequestStatus.submitted ||
      status == RequestStatus.accepted ||
      status == RequestStatus.awaitingDropoff;

  bool get isActive =>
      status == RequestStatus.submitted ||
      status == RequestStatus.accepted ||
      status == RequestStatus.awaitingDropoff ||
      status == RequestStatus.readyForCollection;
}

class AppNotification {
  AppNotification({
    required this.id,
    required this.en,
    required this.ar,
    required this.time,
    this.read = false,
    this.mandatory = false,
  });

  final String id;
  final String en;
  final String ar;
  final DateTime time;
  bool read;
  final bool mandatory;

  String text(bool isAr) => isAr ? ar : en;
}

class UserProfile {
  UserProfile({
    required this.name,
    required this.mobile,
    this.email,
    required this.governorate,
  });

  String name;
  String mobile;
  String? email;
  Governorate governorate;
}
