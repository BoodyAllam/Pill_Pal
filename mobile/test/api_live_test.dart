import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:pillpal/api/api_client.dart';
import 'package:pillpal/api/session_store.dart';
import 'package:pillpal/core/app_state.dart';
import 'package:pillpal/core/models.dart';

/// End-to-end check of AppState in API mode against a running backend.
///
///   cd backend; $env:PORT='3111'; $env:PUBLIC_BASE_URL='http://localhost:3111'; node src/server.js
///   cd pillpal; $env:PILLPAL_LIVE_API='http://localhost:3111'; flutter test test/api_live_test.dart
///
/// Skipped when PILLPAL_LIVE_API is not set, so plain `flutter test` stays offline.
void main() {
  final url = Platform.environment['PILLPAL_LIVE_API'];
  final skip = url == null ? 'set PILLPAL_LIVE_API to run' : null;

  AppState newApp() => AppState(api: ApiClient(baseUrl: url!));

  group('AppState against the real API', () {
    test('login loads the seeded demo state', () async {
      final app = newApp();
      expect(app.useApi, isTrue);
      expect(await app.login('01000000000', 'WrongPass1'), 'err_login');
      expect(await app.login('01000000000', 'Password1'), isNull);
      expect(app.loggedIn, isTrue);
      expect(app.searchable.length, 8);
      expect(app.myListings.length, 4);
      expect(app.incoming.length, 1);
      expect(app.outgoing.length, 1);
      expect(app.notifications.length, 3);

      // Seeker sees the collection code for the ready request.
      final ready = app.outgoing.single;
      expect(ready.status, RequestStatus.readyForCollection);
      expect(ready.code, 'PL4N8R');
      expect(ready.qr, isNotNull);
      // Donor must not see the seeker's collection code.
      expect(app.incoming.single.code, isNull);
      app.dispose();
    }, skip: skip);

    test('staff accounts are refused in the member app', () async {
      final app = newApp();
      expect(await app.login('01555555555', 'Password1'), 'err_forbidden');
      expect(app.loggedIn, isFalse);
      app.dispose();
    }, skip: skip);

    test('request, accept, cancel and error mapping', () async {
      final app = newApp();
      await app.login('01000000000', 'Password1');

      // Own listing cannot be requested.
      final own = app.myListings.firstWhere((l) => l.status == ListingStatus.approved);
      expect(
        await app.submitRequest(
            listing: own, quantity: 1, partner: own.partner, hasPrescription: false),
        'err_own_listing',
      );

      // Rx listing without prescription is refused by the server.
      final rx = app.searchable.firstWhere((l) => l.rxRequired);
      expect(
        await app.submitRequest(
            listing: rx, quantity: 1, partner: rx.partner, hasPrescription: false),
        'err_rx_required',
      );

      // A valid request is created and shows up as outgoing.
      final plain = app.searchable.firstWhere((l) => !l.rxRequired && l.quantity > 1);
      final before = app.outgoing.length;
      expect(
        await app.submitRequest(
            listing: plain, quantity: 1, partner: plain.partner, hasPrescription: false),
        isNull,
      );
      expect(app.outgoing.length, before + 1);
      final created = app.outgoing.first;
      expect(created.status, RequestStatus.submitted);
      expect(created.code, isNull); // no code until the donor accepts

      // Donor accepts the incoming one, which gives the donor a drop-off code.
      final inc = app.incoming.single;
      expect(await app.respondToRequest(inc, accept: true), isNull);
      final accepted = app.incoming.firstWhere((r) => r.id == inc.id);
      expect(accepted.status, RequestStatus.awaitingDropoff);
      expect(accepted.code, isNotNull);
      expect(accepted.qr, isNotNull);

      // Seeker cancels with a valid reason.
      expect(await app.cancelRequest(created, 'reason_changed_mind'), isNull);
      expect(app.outgoing.firstWhere((r) => r.id == created.id).status,
          RequestStatus.cancelled);
      app.dispose();
    }, skip: skip);

    test('notifications, prefs, profile and report', () async {
      final app = newApp();
      await app.login('01000000000', 'Password1');
      expect(app.unreadCount, greaterThan(0));
      app.markAllRead();
      await Future<void>.delayed(const Duration(milliseconds: 300));
      await app.refresh();
      expect(app.unreadCount, 0);

      app.setPref(email: true);
      await Future<void>.delayed(const Duration(milliseconds: 300));
      await app.refresh();
      expect(app.prefEmail, isTrue);
      app.setPref(email: false);
      await Future<void>.delayed(const Duration(milliseconds: 300));

      final err = await app.updateProfile(
          name: 'Demo Renamed', email: '', gov: app.user!.governorate);
      expect(err, isNull);
      expect(await app.changePassword('Wrong1234', 'Password2'), 'err_current_password');

      final l = app.searchable.first;
      expect(
        await app.submitReport(
            targetType: 'LISTING',
            targetId: l.id,
            category: 'report_cat_misuse',
            text: 'Looks suspicious'),
        isNull,
      );
      expect(
        await app.submitReport(
            targetType: 'LISTING', targetId: l.id, category: 'x', text: 'no'),
        'err_validation',
      );
      app.dispose();
    }, skip: skip);

    test('register + verify OTP creates a member session', () async {
      final app = newApp();
      final mobile = '010${DateTime.now().millisecondsSinceEpoch % 100000000}'.padRight(11, '0').substring(0, 11);
      expect(
        await app.register(
            name: 'Flutter Tester',
            mobile: mobile,
            password: 'Password1',
            gov: const Governorate('Cairo', 'القاهرة')),
        isNull,
      );
      expect(await app.verifyOtp('000000'), 'otp_wrong');
      expect(app.otpAttemptsLeft, 2);
      expect(await app.verifyOtp('123456'), isNull);
      expect(app.loggedIn, isTrue);
      expect(app.user!.mobile, mobile);
      // Second registration with the same number is refused.
      final again = newApp();
      expect(
        await again.register(
            name: 'Dup', mobile: mobile, password: 'Password1', gov: app.user!.governorate),
        'err_mobile_exists',
      );
      again.dispose();
      app.dispose();
    }, skip: skip);

    test('listing creation with photos goes to review', () async {
      final app = newApp();
      await app.login('01000000000', 'Password1');
      final before = app.myListings.length;
      // Fewer than 2 photos is refused by the server.
      final one = await app.addListing(
        catalogId: 'c1',
        nameEn: 'Panadol',
        nameAr: 'بنادول',
        ingredient: 'Paracetamol',
        strength: '500 mg',
        form: 'tablet',
        quantity: 5,
        expiry: DateTime.now().add(const Duration(days: 400)),
        storage: 'room_temp',
        pack: 'sealed_original',
        gov: app.user!.governorate,
        area: 'Nasr City',
        partner: app.searchable.first.partner,
        images: [_png()],
      );
      expect(one, 'err_photo_count');
      final ok = await app.addListing(
        catalogId: 'c1',
        nameEn: 'Panadol',
        nameAr: 'بنادول',
        ingredient: 'Paracetamol',
        strength: '500 mg',
        form: 'tablet',
        quantity: 5,
        expiry: DateTime.now().add(const Duration(days: 400)),
        storage: 'room_temp',
        pack: 'sealed_original',
        gov: app.user!.governorate,
        area: 'Nasr City',
        partner: app.searchable.first.partner,
        images: [_png(), _png()],
      );
      expect(ok, isNull);
      expect(app.myListings.length, before + 1);
      expect(app.myListings.first.status, ListingStatus.pendingReview);
      expect(app.myListings.first.imageUrls.length, 2);

      // Can replace images on pending listing
      final pendingListing = app.myListings.first;
      expect(
        await app.replaceListingImages(pendingListing, [_png(), _png(), _png()]),
        isNull,
      );
      expect(app.myListings.firstWhere((l) => l.id == pendingListing.id).imageUrls.length, 3);
      app.dispose();
    }, skip: skip);

    test('dynamic reference catalogs load and session restores from SessionStore', () async {
      final store = MemorySessionStore();
      final app1 = AppState(api: ApiClient(baseUrl: url!), sessionStore: store);
      expect(await app1.login('01000000000', 'Password1'), isNull);
      expect(app1.governorates.length, greaterThanOrEqualTo(19));
      expect(app1.partners.length, greaterThanOrEqualTo(4));
      expect(app1.catalog.length, greaterThanOrEqualTo(10));
      expect(app1.categories.length, greaterThanOrEqualTo(9));
      app1.dispose();

      // New AppState restores persisted session cleanly from SessionStore
      final app2 = AppState(api: ApiClient(baseUrl: url), sessionStore: store);
      await app2.restoreSession();
      expect(app2.loggedIn, isTrue);
      expect(app2.user!.mobile, '01000000000');

      // Changing password revokes tokens and clears local session immediately
      final regApp = newApp();
      final mob = '010${(DateTime.now().millisecondsSinceEpoch + 777) % 100000000}'.padRight(11, '0').substring(0, 11);
      expect(
        await regApp.register(
            name: 'PwRotator', mobile: mob, password: 'Password1', gov: app2.governorates.first),
        isNull,
      );
      expect(await regApp.verifyOtp('123456'), isNull);
      expect(await regApp.changePassword('Password1', 'Password2'), isNull);
      expect(regApp.loggedIn, isFalse);
      expect(await regApp.login(mob, 'Password2'), isNull);
      expect(regApp.loggedIn, isTrue);
      regApp.dispose();
      app2.dispose();
    }, skip: skip);

    test('demo advance moves a pending listing to approved', () async {
      final app = newApp();
      await app.login('01000000000', 'Password1');
      expect(await app.demoAdvance(), isNull);
      expect(
          app.myListings.where((l) => l.status == ListingStatus.pendingReview), isEmpty);
      app.dispose();
    }, skip: skip);

    test('wrong server gives a network error key', () async {
      final app = AppState(api: ApiClient(baseUrl: 'http://127.0.0.1:1'));
      expect(await app.login('01000000000', 'Password1'), 'err_network');
      app.dispose();
    });
  });
}

/// A valid 1x1 PNG.
Uint8List _png() => Uint8List.fromList(const [
      0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D,
      0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00,
      0x0D, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0xF8, 0xCF, 0xC0, 0xF0,
      0x1F, 0x00, 0x05, 0x00, 0x01, 0xFF, 0x89, 0x99, 0x3D, 0x1D, 0x00, 0x00,
      0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ]);
