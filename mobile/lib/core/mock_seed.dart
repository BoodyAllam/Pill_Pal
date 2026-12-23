import 'app_state.dart';
import 'data.dart';
import 'models.dart';

/// Offline demo data used when no API_URL is configured (mock mode).
extension MockSeed on AppState {
  Governorate _gov(String en) =>
      kGovernorates.firstWhere((g) => g.en == en, orElse: () => kGovernorates.first);

  DateTime _inDays(int d) => DateTime.now().add(Duration(days: d));

  void seedMock() {
    Listing mk(
      String id,
      String en,
      String ar,
      String ing,
      String strength,
      String form,
      int qty,
      int days,
      String gov,
      String area,
      double km,
      Partner p, {
      bool mine = false,
      ListingStatus status = ListingStatus.approved,
      bool rx = false,
      String? note,
    }) =>
        Listing(
          id: id,
          nameEn: en,
          nameAr: ar,
          ingredient: ing,
          strength: strength,
          form: form,
          quantity: qty,
          expiry: _inDays(days),
          batch: 'B${id.hashCode.abs() % 9000 + 1000}',
          storage: 'room_temp',
          pack: 'sealed_original',
          governorate: _gov(gov),
          area: area,
          distanceKm: km,
          status: status,
          partner: p,
          mine: mine,
          rxRequired: rx,
          reviewNote: note,
        );

    final p = kPartners;
    listings.addAll([
      mk('L1', 'Panadol', 'بنادول', 'Paracetamol', '500 mg', 'tablet', 24, 420,
          'Cairo', 'Nasr City', 2.3, p[0]),
      mk('L2', 'Brufen', 'بروفين', 'Ibuprofen', '400 mg', 'tablet', 30, 210,
          'Cairo', 'Heliopolis', 6.8, p[0]),
      mk('L3', 'Augmentin', 'أوجمنتين', 'Amoxicillin / Clavulanate', '1 g',
          'tablet', 14, 150, 'Giza', 'Dokki', 9.2, p[1], rx: true),
      mk('L4', 'Ventolin', 'فنتولين', 'Salbutamol', '100 mcg', 'inhaler', 1,
          310, 'Cairo', 'Maadi', 12.4, p[2]),
      mk('L5', 'Glucophage', 'جلوكوفاج', 'Metformin', '500 mg', 'tablet', 60,
          260, 'Alexandria', 'Smouha', 180, p[3], rx: true),
      mk('L6', 'Zyrtec', 'زيرتك', 'Cetirizine', '10 mg', 'tablet', 10, 95,
          'Giza', 'Mohandessin', 7.1, p[1]),
      mk('L7', 'Cataflam', 'كاتافلام', 'Diclofenac', '50 mg', 'tablet', 20,
          380, 'Cairo', 'New Cairo', 18.6, p[2]),
      mk('L8', 'Antinal', 'أنتينال', 'Nifuroxazide', '200 mg', 'capsule', 12,
          175, 'Cairo', 'Zamalek', 5.5, p[0]),
      // Mine (donor view) ------------------------------------------------
      mk('L9', 'Panadol Extra', 'بنادول إكسترا', 'Paracetamol / Caffeine',
          '500/65 mg', 'tablet', 20, 300, 'Cairo', 'Nasr City', 0, p[0],
          mine: true, status: ListingStatus.approved),
      mk('L10', 'Flagyl', 'فلاجيل', 'Metronidazole', '500 mg', 'tablet', 15,
          240, 'Cairo', 'Nasr City', 0, p[0],
          mine: true, status: ListingStatus.pendingReview, rx: true),
      mk('L11', 'Concor', 'كونكور', 'Bisoprolol', '5 mg', 'tablet', 28, 200,
          'Cairo', 'Nasr City', 0, p[2],
          mine: true,
          status: ListingStatus.infoRequested,
          rx: true,
          note: 'Please upload a clearer photo of the batch number.'),
      mk('L12', 'Cetal', 'سيتال', 'Paracetamol', '1 g', 'tablet', 8, 40,
          'Cairo', 'Nasr City', 0, p[0],
          mine: true,
          status: ListingStatus.rejected,
          note: 'Remaining validity is below the 90-day minimum.'),
    ]);

    requests.addAll([
      MedRequest(
        id: 'R1',
        listing: listings.firstWhere((l) => l.id == 'L9'),
        quantity: 10,
        partner: kPartners[0],
        status: RequestStatus.submitted,
        createdAt: DateTime.now().subtract(const Duration(hours: 6)),
        incoming: true,
        otherParty: 'Seeker #4821',
        code: 'K7M2QX',
      ),
      MedRequest(
        id: 'R2',
        listing: listings.firstWhere((l) => l.id == 'L2'),
        quantity: 10,
        partner: kPartners[0],
        status: RequestStatus.readyForCollection,
        createdAt: DateTime.now().subtract(const Duration(days: 2)),
        incoming: false,
        otherParty: 'Donor',
        code: 'PL4N8R',
      ),
    ]);

    notifications.addAll([
      AppNotification(
        id: 'N1',
        en: 'Your request for "Brufen" is ready for collection at El Ezaby Pharmacy - Nasr City.',
        ar: 'طلبك على "بروفين" جاهز للاستلام من صيدلية العزبي - مدينة نصر.',
        time: DateTime.now().subtract(const Duration(hours: 3)),
      ),
      AppNotification(
        id: 'N2',
        en: 'New request received for your listing "Panadol Extra". Please respond within 48 hours.',
        ar: 'وصلك طلب جديد على إعلانك "بنادول إكسترا". يرجى الرد خلال 48 ساعة.',
        time: DateTime.now().subtract(const Duration(hours: 6)),
      ),
      AppNotification(
        id: 'N3',
        en: 'Safety reminder: PillPal is not a substitute for a physician or pharmacist.',
        ar: 'تذكير: بيلبال ليس بديلاً عن الطبيب أو الصيدلي.',
        time: DateTime.now().subtract(const Duration(days: 1)),
        read: true,
        mandatory: true,
      ),
    ]);
  }
}
