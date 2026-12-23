/**
 * Reference + demo data. Mirrors lib/core/data.dart in the Flutter app.
 * Governorate ids 1..19 follow the same order as kGovernorates in the app.
 */
export const GOVERNORATES = [
  [1, 'Cairo', 'القاهرة', 30.0444, 31.2357],
  [2, 'Giza', 'الجيزة', 30.0131, 31.2089],
  [3, 'Alexandria', 'الإسكندرية', 31.2001, 29.9187],
  [4, 'Qalyubia', 'القليوبية', 30.4292, 31.2007],
  [5, 'Dakahlia', 'الدقهلية', 31.0409, 31.3785],
  [6, 'Sharqia', 'الشرقية', 30.5877, 31.502],
  [7, 'Gharbia', 'الغربية', 30.7865, 31.0004],
  [8, 'Menoufia', 'المنوفية', 30.5972, 30.9876],
  [9, 'Beheira', 'البحيرة', 31.0341, 30.4682],
  [10, 'Fayoum', 'الفيوم', 29.3084, 30.8428],
  [11, 'Minya', 'المنيا', 28.1099, 30.7503],
  [12, 'Assiut', 'أسيوط', 27.1783, 31.1859],
  [13, 'Sohag', 'سوهاج', 26.5569, 31.6948],
  [14, 'Qena', 'قنا', 26.1551, 32.7160],
  [15, 'Luxor', 'الأقصر', 25.6872, 32.6396],
  [16, 'Aswan', 'أسوان', 24.0889, 32.8998],
  [17, 'Port Said', 'بورسعيد', 31.2653, 32.3019],
  [18, 'Suez', 'السويس', 29.9668, 32.5498],
  [19, 'Ismailia', 'الإسماعيلية', 30.5965, 32.2715],
].map(([id, nameEn, nameAr, lat, lng]) => ({ id, nameEn, nameAr, lat, lng }));

export const CATEGORIES = [
  [1, 'Analgesics & Antipyretics', 'مسكنات وخافضات حرارة'],
  [2, 'Antibiotics', 'مضادات حيوية'],
  [3, 'Cardiovascular', 'أمراض القلب والضغط'],
  [4, 'Diabetes & Endocrine', 'السكري والغدد الصماء'],
  [5, 'Respiratory', 'الجهاز التنفسي'],
  [6, 'Gastrointestinal', 'الجهاز الهضمي'],
  [7, 'Allergy & Antihistamines', 'الحساسية ومضادات الهيستامين'],
  [8, 'Dermatology & Topical', 'الجلدية والموضعية'],
  [9, 'Other Medicines', 'أدوية أخرى'],
].map(([id, nameEn, nameAr]) => ({ id, nameEn, nameAr }));

export const PARTNERS = [
  {
    id: 'p1', type: 'PHARMACY',
    nameEn: 'El Ezaby Pharmacy - Nasr City', nameAr: 'صيدلية العزبي - مدينة نصر',
    addressEn: '12 Abbas El Akkad St, Nasr City, Cairo', addressAr: '12 شارع عباس العقاد، مدينة نصر، القاهرة',
    governorateId: 1, licenseNo: 'PH-1001', licenseExpiry: '2030-12-31',
    lat: 30.0626, lng: 31.3467, workingHours: '09:00 - 23:00', status: 'ACTIVE', licenseStatus: 'VERIFIED',
  },
  {
    id: 'p2', type: 'NGO',
    nameEn: 'Resala Charity - Dokki', nameAr: 'جمعية رسالة - الدقي',
    addressEn: '5 Tahrir St, Dokki, Giza', addressAr: '5 شارع التحرير، الدقي، الجيزة',
    governorateId: 2, licenseNo: 'NGO-2002', licenseExpiry: '2030-12-31',
    lat: 30.0384, lng: 31.2119, workingHours: '10:00 - 18:00', status: 'ACTIVE', licenseStatus: 'VERIFIED',
  },
  {
    id: 'p3', type: 'PHARMACY',
    nameEn: 'Seif Pharmacy - Maadi', nameAr: 'صيدلية سيف - المعادي',
    addressEn: '9 Road 9, Maadi, Cairo', addressAr: '9 شارع 9، المعادي، القاهرة',
    governorateId: 1, licenseNo: 'PH-1003', licenseExpiry: '2030-12-31',
    lat: 29.9602, lng: 31.2569, workingHours: '08:00 - 24:00', status: 'ACTIVE', licenseStatus: 'VERIFIED',
  },
  {
    id: 'p4', type: 'NGO',
    nameEn: 'Misr Charity - Alexandria', nameAr: 'جمعية مصر الخير - الإسكندرية',
    addressEn: '33 Cornish Rd, Alexandria', addressAr: '33 شارع الكورنيش، الإسكندرية',
    governorateId: 3, licenseNo: 'NGO-2004', licenseExpiry: '2030-12-31',
    lat: 31.2156, lng: 29.9553, workingHours: '10:00 - 17:00', status: 'ACTIVE', licenseStatus: 'VERIFIED',
  },
];

export const CATALOG = [
  ['c1', 'Panadol', 'بنادول', 'Paracetamol', '500 mg', 'tablet', false, 1],
  ['c2', 'Brufen', 'بروفين', 'Ibuprofen', '400 mg', 'tablet', false, 1],
  ['c3', 'Augmentin', 'أوجمنتين', 'Amoxicillin / Clavulanate', '1 g', 'tablet', true, 2],
  ['c4', 'Cataflam', 'كاتافلام', 'Diclofenac', '50 mg', 'tablet', false, 1],
  ['c5', 'Glucophage', 'جلوكوفاج', 'Metformin', '500 mg', 'tablet', true, 4],
  ['c6', 'Concor', 'كونكور', 'Bisoprolol', '5 mg', 'tablet', true, 3],
  ['c7', 'Ventolin', 'فنتولين', 'Salbutamol', '100 mcg', 'inhaler', false, 5],
  ['c8', 'Antinal', 'أنتينال', 'Nifuroxazide', '200 mg', 'capsule', false, 6],
  ['c9', 'Flagyl', 'فلاجيل', 'Metronidazole', '500 mg', 'tablet', true, 2],
  ['c10', 'Zyrtec', 'زيرتك', 'Cetirizine', '10 mg', 'tablet', false, 7],
].map(([id, nameEn, nameAr, activeIngredient, strength, dosageForm, rxRequired, categoryId]) => ({
  id, nameEn, nameAr, activeIngredient, strength, dosageForm, category: null, categoryId, rxRequired, restricted: false, restrictionReason: null, active: true,
}));

/** Demo restricted list (BR-02). Production list is owned by the administrator. */
export const RESTRICTED_TERMS = [
  'morphine', 'tramadol', 'codeine', 'diazepam', 'insulin',
  'مورفين', 'ترامادول', 'كودايين', 'ديازيبام', 'انسولين', 'إنسولين',
];

/** Other donors' published listings (what the seeker sees in search). */
export const SEED_LISTINGS = [
  // [catalogId, qty, daysToExpiry, govId, area, lat, lng, partnerId]
  ['c1', 24, 420, 1, 'Nasr City', 30.06, 31.34, 'p1'],
  ['c2', 30, 210, 1, 'Heliopolis', 30.09, 31.32, 'p1'],
  ['c3', 14, 150, 2, 'Dokki', 30.04, 31.21, 'p2'],
  ['c7', 1, 310, 1, 'Maadi', 29.96, 31.26, 'p3'],
  ['c5', 60, 260, 3, 'Smouha', 31.21, 29.94, 'p4'],
  ['c10', 10, 95, 2, 'Mohandessin', 30.06, 31.2, 'p2'],
  ['c4', 20, 380, 1, 'New Cairo', 30.03, 31.47, 'p3'],
  ['c8', 12, 175, 1, 'Zamalek', 30.06, 31.22, 'p1'],
];
