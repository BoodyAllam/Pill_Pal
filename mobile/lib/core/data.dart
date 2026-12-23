import 'models.dart';

const kGovernorates = <Governorate>[
  Governorate('Cairo', 'القاهرة'),
  Governorate('Giza', 'الجيزة'),
  Governorate('Alexandria', 'الإسكندرية'),
  Governorate('Qalyubia', 'القليوبية'),
  Governorate('Dakahlia', 'الدقهلية'),
  Governorate('Sharqia', 'الشرقية'),
  Governorate('Gharbia', 'الغربية'),
  Governorate('Menoufia', 'المنوفية'),
  Governorate('Beheira', 'البحيرة'),
  Governorate('Fayoum', 'الفيوم'),
  Governorate('Minya', 'المنيا'),
  Governorate('Assiut', 'أسيوط'),
  Governorate('Sohag', 'سوهاج'),
  Governorate('Qena', 'قنا'),
  Governorate('Luxor', 'الأقصر'),
  Governorate('Aswan', 'أسوان'),
  Governorate('Port Said', 'بورسعيد'),
  Governorate('Suez', 'السويس'),
  Governorate('Ismailia', 'الإسماعيلية'),
];

const kPartners = <Partner>[
  Partner(
    id: 'p1',
    nameEn: 'El Ezaby Pharmacy - Nasr City',
    nameAr: 'صيدلية العزبي - مدينة نصر',
    addressEn: '12 Abbas El Akkad St, Nasr City, Cairo',
    addressAr: '12 شارع عباس العقاد، مدينة نصر، القاهرة',
    hours: '09:00 - 23:00',
  ),
  Partner(
    id: 'p2',
    nameEn: 'Resala Charity - Dokki',
    nameAr: 'جمعية رسالة - الدقي',
    addressEn: '5 Tahrir St, Dokki, Giza',
    addressAr: '5 شارع التحرير، الدقي، الجيزة',
    hours: '10:00 - 18:00',
  ),
  Partner(
    id: 'p3',
    nameEn: 'Seif Pharmacy - Maadi',
    nameAr: 'صيدلية سيف - المعادي',
    addressEn: '9 Road 9, Maadi, Cairo',
    addressAr: '9 شارع 9، المعادي، القاهرة',
    hours: '08:00 - 24:00',
  ),
  Partner(
    id: 'p4',
    nameEn: 'Misr Charity - Alexandria',
    nameAr: 'جمعية مصر الخير - الإسكندرية',
    addressEn: '33 Cornish Rd, Alexandria',
    addressAr: '33 شارع الكورنيش، الإسكندرية',
    hours: '10:00 - 17:00',
  ),
];

const kDosageForms = <String>[
  'tablet',
  'capsule',
  'syrup',
  'injection',
  'cream',
  'drops',
  'inhaler',
];

const kStorageConditions = <String>['room_temp', 'cool_dry', 'protected_light'];

const kPackStatuses = <String>['sealed_original', 'sealed_blister'];

/// Small demo catalog (FR-LST-01: name from catalog or free text).
const kCatalog = <CatalogItem>[
  CatalogItem(
    id: 'c1',
    nameEn: 'Panadol',
    nameAr: 'بنادول',
    ingredient: 'Paracetamol',
    strength: '500 mg',
    form: 'tablet',
  ),
  CatalogItem(
    id: 'c2',
    nameEn: 'Brufen',
    nameAr: 'بروفين',
    ingredient: 'Ibuprofen',
    strength: '400 mg',
    form: 'tablet',
  ),
  CatalogItem(
    id: 'c3',
    nameEn: 'Augmentin',
    nameAr: 'أوجمنتين',
    ingredient: 'Amoxicillin / Clavulanate',
    strength: '1 g',
    form: 'tablet',
    rx: true,
  ),
  CatalogItem(
    id: 'c4',
    nameEn: 'Cataflam',
    nameAr: 'كاتافلام',
    ingredient: 'Diclofenac',
    strength: '50 mg',
    form: 'tablet',
  ),
  CatalogItem(
    id: 'c5',
    nameEn: 'Glucophage',
    nameAr: 'جلوكوفاج',
    ingredient: 'Metformin',
    strength: '500 mg',
    form: 'tablet',
    rx: true,
  ),
  CatalogItem(
    id: 'c6',
    nameEn: 'Concor',
    nameAr: 'كونكور',
    ingredient: 'Bisoprolol',
    strength: '5 mg',
    form: 'tablet',
    rx: true,
  ),
  CatalogItem(
    id: 'c7',
    nameEn: 'Ventolin',
    nameAr: 'فنتولين',
    ingredient: 'Salbutamol',
    strength: '100 mcg',
    form: 'inhaler',
  ),
  CatalogItem(
    id: 'c8',
    nameEn: 'Antinal',
    nameAr: 'أنتينال',
    ingredient: 'Nifuroxazide',
    strength: '200 mg',
    form: 'capsule',
  ),
  CatalogItem(
    id: 'c9',
    nameEn: 'Flagyl',
    nameAr: 'فلاجيل',
    ingredient: 'Metronidazole',
    strength: '500 mg',
    form: 'tablet',
    rx: true,
  ),
  CatalogItem(
    id: 'c10',
    nameEn: 'Zyrtec',
    nameAr: 'زيرتك',
    ingredient: 'Cetirizine',
    strength: '10 mg',
    form: 'tablet',
  ),
];

/// Demo restricted list (BR-02 / FR-LST-04). The real list is maintained by
/// the administrator and checked by the backend; this only gives early UX
/// feedback.
const kRestrictedKeywords = <String>[
  'morphine',
  'tramadol',
  'codeine',
  'diazepam',
  'insulin',
  'مورفين',
  'ترامادول',
  'كودايين',
  'ديازيبام',
  'انسولين',
  'إنسولين',
];

/// Default business thresholds (BR-06).
const kMinValidityDays = 90;
const kMaxActiveRequests = 3;
const kMinPhotos = 2;
const kMaxPhotos = 5;
