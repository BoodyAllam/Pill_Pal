import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pillpal/api/api_client.dart';
import 'package:pillpal/api/session_store.dart';
import 'package:pillpal/core/app_state.dart';
import 'package:pillpal/core/models.dart';
import 'package:pillpal/core/utils.dart';
import 'package:pillpal/main.dart';
import 'package:pillpal/screens/request_form_screen.dart';
import 'package:pillpal/widgets/common.dart';

void main() {
  group('SRS rules', () {
    test('FR-SRC-01 fuzzy search tolerates misspellings (edit distance 2)', () {
      expect(fuzzyMatch('panadoll', ['Panadol']), isTrue);
      expect(fuzzyMatch('augmentn', ['Augmentin']), isTrue);
      expect(fuzzyMatch('xyzabc', ['Panadol', 'Paracetamol']), isFalse);
      expect(fuzzyMatch('', ['anything']), isTrue);
    });

    test('FR-SRC-03 distance is rounded to 0.5 km', () {
      expect(formatDistance(2.3), '2.5');
      expect(formatDistance(2.1), '2');
      expect(formatDistance(6.8), '7');
    });

    test('FR-LST-04 restricted medicines are detected (EN + AR)', () {
      expect(isRestrictedName('Tramadol 50mg'), isTrue);
      expect(isRestrictedName('ترامادول'), isTrue);
      expect(isRestrictedName('Panadol'), isFalse);
    });

    test('FR-UAM validators', () {
      expect(isValidMobile('01012345678'), isTrue);
      expect(isValidMobile('0212345678'), isFalse);
      expect(isValidPassword('Password1'), isTrue);
      expect(isValidPassword('short1'), isFalse);
      expect(isValidPassword('onlyletters'), isFalse);
    });
  });

  group('AppState', () {
    test('FR-LST-06 seekers only see approved listings', () {
      final app = AppState();
      expect(app.searchable.every((l) => l.status == ListingStatus.approved), isTrue);
      expect(app.searchable.every((l) => !l.mine), isTrue);
    });

    test('FR-REQ-05 active request limit of 3 is enforced', () async {
      final app = AppState();
      await app.login('01000000000', 'Password1');
      final pool = app.searchable.where((l) => !l.rxRequired).toList();
      var errors = <String?>[];
      for (var i = 0; i < 4; i++) {
        errors.add(await app.submitRequest(
          listing: pool[i % pool.length],
          quantity: 1,
          partner: pool.first.partner,
          hasPrescription: false,
        ));
      }
      // One request already exists in the seed data, so the 3rd new one fails.
      expect(errors.contains('err_request_limit'), isTrue);
      expect(app.activeOutgoingCount, 3);
    });

    test('FR-REQ-02 prescription is required for Rx medicines', () async {
      final app = AppState();
      await app.login('01000000000', 'Password1');
      final rx = app.searchable.firstWhere((l) => l.rxRequired);
      final err = await app.submitRequest(
        listing: rx,
        quantity: 1,
        partner: rx.partner,
        hasPrescription: false,
      );
      expect(err, 'err_rx_required');
    });

    test('OTP accepts only the demo code', () async {
      final app = AppState();
      final gov = app.listings.first.governorate;
      expect(
        await app.register(
            name: 'Test User', mobile: '01111111111', password: 'Password1', gov: gov),
        isNull,
      );
      expect(await app.verifyOtp('000000'), 'otp_wrong');
      expect(await app.verifyOtp(AppState.demoOtp), isNull);
      expect(app.loggedIn, isTrue);
    });
  });

  group('UI', () {
    testWidgets('login with the demo account reaches the home screen', (tester) async {
      tester.view.physicalSize = const Size(800, 1600);
      tester.view.devicePixelRatio = 2;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(const PillPalApp());
      await tester.pumpAndSettle();
      await tester.tap(find.text('Log in'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField).at(0), '01000000000');
      await tester.enterText(find.byType(TextFormField).at(1), 'Password1');
      await tester.tap(find.widgetWithText(FilledButton, 'Log in'));
      await tester.pumpAndSettle();
      expect(find.text('Hello, Ahmed'), findsOneWidget);
      expect(find.byType(NavigationBar), findsOneWidget);
    });

    testWidgets('switching to Arabic flips the layout to RTL', (tester) async {
      tester.view.physicalSize = const Size(800, 1600);
      tester.view.devicePixelRatio = 2;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(const PillPalApp());
      await tester.pumpAndSettle();
      await tester.tap(find.text('العربية'));
      await tester.pumpAndSettle();
      expect(find.text('إنشاء حساب'), findsOneWidget);
      final dir = Directionality.of(tester.element(find.text('إنشاء حساب')));
      expect(dir, TextDirection.rtl);
    });
  });

  group('Walkthrough (no layout overflows)', () {
    for (final arabic in [false, true]) {
      testWidgets('all tabs and main flows, arabic=$arabic', (tester) async {
        tester.view.physicalSize = const Size(750, 1500);
        tester.view.devicePixelRatio = 2;
        addTearDown(tester.view.reset);

        await tester.pumpWidget(const PillPalApp());
        await tester.pumpAndSettle();
        if (arabic) {
          await tester.tap(find.text('العربية'));
          await tester.pumpAndSettle();
        }
        await tester.tap(find.byType(OutlinedButton).first);
        await tester.pumpAndSettle();
        await tester.enterText(find.byType(TextFormField).at(0), '01000000000');
        await tester.enterText(find.byType(TextFormField).at(1), 'Password1');
        await tester.tap(find.byType(FilledButton).first);
        await tester.pumpAndSettle();

        // Visit every bottom-nav tab.
        for (var i = 0; i < 5; i++) {
          await tester.tap(find.descendant(
              of: find.byType(NavigationBar),
              matching: find.byType(NavigationDestination).at(i)));
          await tester.pumpAndSettle();
        }

        // Search tab: open the first result, then the request form.
        await tester.tap(find.descendant(
            of: find.byType(NavigationBar),
            matching: find.byType(NavigationDestination).at(1)));
        await tester.pumpAndSettle();
        await tester.tap(find.byType(ListingCard).first);
        await tester.pumpAndSettle();
        await tester.scrollUntilVisible(find.byIcon(Icons.send_rounded), 300,
            scrollable: find.byType(Scrollable).first);
        await tester.drag(find.byType(ListView).first, const Offset(0, -300));
        await tester.pumpAndSettle();
        await tester.tap(find.byIcon(Icons.send_rounded));
        await tester.pumpAndSettle();
        expect(find.byType(RequestFormScreen), findsOneWidget);
      });
    }
  });

  group('Session & security', () {
    test('in-flight refresh cannot restore a session cleared by logout', () async {
      final refreshCompleter = Completer<http.Response>();
      var refreshCalls = 0;
      final client = MockClient((req) async {
        if (req.url.path.endsWith('/auth/refresh')) {
          refreshCalls += 1;
          return refreshCompleter.future;
        }
        return http.Response(
          jsonEncode({'code': 'ERR_TOKEN_INVALID', 'message': 'Expired'}),
          401,
        );
      });

      final store = MemorySessionStore();
      final api = ApiClient(baseUrl: 'http://localhost:3000', client: client);
      final app = AppState(api: api, sessionStore: store);
      api.setTokens('old-access', 'old-refresh');

      final pending = api.get('/users/me');
      await Future<void>.delayed(const Duration(milliseconds: 20));
      expect(refreshCalls, 1);

      // Logout happens while /auth/refresh is still in flight
      app.logout();

      // Now the slow /auth/refresh returns 200 OK with new tokens
      refreshCompleter.complete(http.Response(
        jsonEncode({'accessToken': 'new-access', 'refreshToken': 'new-refresh'}),
        200,
      ));

      await expectLater(pending, throwsA(isA<ApiException>()));
      expect(api.accessToken, isNull);
      expect(api.refreshToken, isNull);
      expect(await store.read(), isNull);
      app.dispose();
    });
  });
}