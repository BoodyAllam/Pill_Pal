import 'dart:async';
import 'dart:math';
import 'dart:typed_data';

import 'package:flutter/foundation.dart' show TargetPlatform, defaultTargetPlatform, kIsWeb;
import 'package:material_ui/material_ui.dart';

import '../api/api_client.dart';
import '../api/api_mappers.dart';
import '../api/session_store.dart';
import 'data.dart';
import 'mock_seed.dart';
import 'models.dart';
import 'strings.dart';
import 'utils.dart';

/// Single source of truth for the UI. Two modes, picked at build time:
///  * mock (optional offline academic demo when API_URL is unset and ENABLE_OFFLINE_DEMO=true)
///  * API: `--dart-define=API_URL=http://localhost:3000` talks to the backend.
class AppState extends ChangeNotifier {
  AppState({ApiClient? api, SessionStore? sessionStore})
      : api = api ?? ApiClient.fromEnvironment(),
        _sessionStore = sessionStore ?? MemorySessionStore() {
    final client = this.api;
    if (client == null) {
      if (allowOfflineDemo) {
        seedMock();
      }
    } else {
      client.onSessionExpired = _sessionExpired;
      client.onTokensUpdated = (at, rt) {
        unawaited(_sessionStore.write(StoredSession(accessToken: at, refreshToken: rt)));
      };
    }
  }

  /// null when API_URL is not configured.
  ApiClient? api;
  final SessionStore _sessionStore;
  bool get useApi => api != null;

  String get currentServerUrl => api?.baseUrl ?? '';

  Future<bool> setServerUrl(String url) async {
    final cleanUrl = url.trim().replaceAll(RegExp(r'/+$'), '');
    if (cleanUrl.isEmpty) return false;
    if (api != null) {
      api!.baseUrl = cleanUrl;
    } else {
      api = ApiClient(baseUrl: cleanUrl);
      api!.onSessionExpired = _sessionExpired;
      api!.onTokensUpdated = (at, rt) {
        unawaited(_sessionStore.write(StoredSession(accessToken: at, refreshToken: rt)));
      };
    }
    notifyListeners();
    try {
      await refresh();
      return true;
    } catch (_) {
      return false;
    }
  }

  static const String _appEnv = String.fromEnvironment('APP_ENV');
  static const bool _prodFlag = bool.fromEnvironment('PRODUCTION', defaultValue: false);
  static bool get isProduction => _prodFlag || _appEnv == 'production';
  static const bool enableOfflineDemo =
      bool.fromEnvironment('ENABLE_OFFLINE_DEMO', defaultValue: true);
  static const bool showDemoHint =
      bool.fromEnvironment('SHOW_DEMO_HINT', defaultValue: true);

  bool get allowOfflineDemo => !useApi && enableOfflineDemo && !isProduction;
  bool get showDemoControls => !isProduction && showDemoHint;
  bool get isConfigMissing => !useApi && !allowOfflineDemo;

  bool restoring = false;

  // Dynamic reference catalogs loaded from server in API mode, seeded from static lists offline.
  List<Governorate> governorates = List.of(kGovernorates);
  List<Partner> partners = List.of(kPartners);
  List<CatalogItem> catalog = List.of(kCatalog);
  List<MedicineCategory> categories = const [];

  // ---------------------------------------------------------------- language
  bool isAr = false;

  TextDirection get direction => isAr ? TextDirection.rtl : TextDirection.ltr;

  void setLanguage(bool ar) {
    isAr = ar;
    notifyListeners();
  }

  String t(String key, [Map<String, String> args = const {}]) =>
      tr(key, isAr, args);

  // ------------------------------------------------------------------ errors
  /// Remaining OTP tries from the last wrong-code error (API mode).
  int? otpAttemptsLeft;

  /// Runs an API call and converts failures into an error key.
  Future<String?> _guard(Future<dynamic> Function() fn) async {
    try {
      await fn();
      return null;
    } on ApiException catch (e) {
      otpAttemptsLeft = e.attemptsLeft;
      return errorKeyFor(e.code);
    } on Exception {
      return 'err_network';
    } on Error {
      return 'err_generic';
    }
  }

  /// [_guard] + reload the data so the screens show the new server state.
  Future<String?> _apiCall(Future<dynamic> Function() fn) async {
    final err = await _guard(fn);
    if (err == null) await refresh();
    return err;
  }

  /// Fire and forget (read receipts, preferences): the UI is already updated.
  void _fire(Future<dynamic> Function() fn) => unawaited(_guard(fn));

  // -------------------------------------------------------------------- auth
  UserProfile? user;
  bool isGuest = false;

  bool get loggedIn => user != null;

  /// Registered demo accounts (mock mode): mobile -> password.
  final Map<String, String> _accounts = {'01000000000': 'Password1'};

  String? pendingMobile;
  String? _pendingName;
  String? _pendingPassword;
  Governorate? _pendingGov;
  bool _pendingResetFlow = false;
  String? _resetCode;

  static const demoOtp = '123456';
  static const policyVersion = '2026-12-v1';

  Future<void> restoreSession() async {
    final c = api;
    if (c == null) return;
    restoring = true;
    notifyListeners();
    try {
      unawaited(refreshReferenceData());
      final saved = await _sessionStore.read();
      if (saved == null) return;
      c.setTokens(saved.accessToken, saved.refreshToken);
      final me = await c.get('/users/me') as Map<String, dynamic>;
      if (me['role'] != 'MEMBER') {
        c.clearTokens();
        await _sessionStore.clear();
        return;
      }
      user = userFromJson(me, govs: governorates);
      isGuest = false;
      _poll ??= Timer.periodic(const Duration(seconds: 30), (_) {
        if (loggedIn) unawaited(refresh());
      });
      await refresh();
    } on Exception {
      c.clearTokens();
      await _sessionStore.clear();
      user = null;
    } finally {
      restoring = false;
      notifyListeners();
    }
  }

  Future<void> refreshReferenceData() async {
    final c = api;
    if (c == null) return;
    try {
      final res = await Future.wait([
        c.get('/governorates'),
        c.get('/partners'),
        c.get('/catalog'),
        c.get('/categories'),
      ]);
      governorates = (res[0] as List).cast<Map<String, dynamic>>().map(governorateFromJson).toList();
      partners = (res[1] as List).cast<Map<String, dynamic>>().map(partnerFromJson).toList();
      catalog = (res[2] as List).cast<Map<String, dynamic>>().map(catalogFromJson).toList();
      categories = (res[3] as List).cast<Map<String, dynamic>>().map(categoryFromJson).toList();
      notifyListeners();
    } on Exception {
      // Keep previously loaded reference catalogs on transient failure.
    }
  }

  void continueAsGuest() {
    isGuest = true;
    notifyListeners();
    if (useApi) unawaited(refresh());
  }

  void leaveGuest() {
    isGuest = false;
    notifyListeners();
  }

  // API: POST /api/v1/auth/register
  Future<String?> register({
    required String name,
    required String mobile,
    required String password,
    required Governorate gov,
  }) async {
    if (!useApi && _accounts.containsKey(mobile)) return 'err_mobile_exists';
    if (useApi) {
      final err = await _guard(() => api!.post('/auth/register', body: {
            'name': name,
            'mobile': mobile,
            'password': password,
            'governorateId': governorateIdOf(gov, governorates),
            'acceptedPolicyVersion': policyVersion,
          }));
      if (err != null) return err;
    }
    pendingMobile = mobile;
    _pendingName = name;
    _pendingPassword = password;
    _pendingGov = gov;
    _pendingResetFlow = false;
    return null;
  }

  // API: POST /api/v1/auth/verify-otp
  Future<String?> verifyOtp(String code) async {
    if (!useApi) {
      if (code != demoOtp) return 'otp_wrong';
      final mobile = pendingMobile!;
      _accounts[mobile] = _pendingPassword!;
      user = UserProfile(
        name: _pendingName!,
        mobile: mobile,
        governorate: _pendingGov!,
      );
      isGuest = false;
      _notify('Welcome to PillPal! Your account is active.',
          'مرحباً بك في بيلبال! تم تفعيل حسابك.',
          mandatory: true);
      notifyListeners();
      return null;
    }
    final err = await _guard(() async {
      final j = await api!.post('/auth/verify-otp',
          body: {'mobile': pendingMobile, 'code': code}) as Map<String, dynamic>;
      _applySession(j);
    });
    if (err == null) await refresh();
    return err;
  }

  // API: POST /api/v1/auth/login
  Future<String?> login(String id, String password) async {
    if (!useApi) {
      final key = id.trim();
      final byMobile = _accounts[key];
      final isDemoEmail = key.toLowerCase() == 'demo@pillpal.eg';
      final ok = (byMobile != null && byMobile == password) ||
          (isDemoEmail && _accounts['01000000000'] == password);
      if (!ok) return 'err_login';
      user ??= UserProfile(
        name: 'Ahmed Hassan',
        mobile: '01000000000',
        email: 'demo@pillpal.eg',
        governorate: kGovernorates.first,
      );
      isGuest = false;
      notifyListeners();
      return null;
    }
    final err = await _guard(() async {
      final j = await api!.post('/auth/login',
          body: {'identifier': id.trim(), 'password': password}) as Map<String, dynamic>;
      // This app is for members (donor + seeker). Staff use their own portals.
      if ((j['user'] as Map)['role'] != 'MEMBER') {
        throw ApiException(403, 'ERR_FORBIDDEN', 'Not a member account');
      }
      _applySession(j);
    });
    if (err == null) await refresh();
    return err;
  }

  void _applySession(Map<String, dynamic> j) {
    api!.setTokens(j['accessToken'] as String, j['refreshToken'] as String);
    user = userFromJson(j['user'] as Map<String, dynamic>, govs: governorates);
    isGuest = false;
    _poll ??= Timer.periodic(const Duration(seconds: 30), (_) {
      if (loggedIn) unawaited(refresh());
    });
  }

  /// The refresh token was rejected: go back to the login screen.
  void _sessionExpired() {
    _clearSession();
    notifyListeners();
  }

  void _clearSession() {
    user = null;
    isGuest = false;
    _poll?.cancel();
    _poll = null;
    if (useApi) {
      api!.clearTokens();
      unawaited(_sessionStore.clear());
      requests.clear();
      notifications.clear();
      listings.removeWhere((l) => l.mine);
    }
  }

  // API: POST /api/v1/auth/forgot-password (always 202: it never reveals
  // whether the number is registered).
  Future<String?> startPasswordReset(String mobile) async {
    if (!useApi && !_accounts.containsKey(mobile)) return 'err_mobile_not_found';
    if (useApi) {
      final err = await _guard(
          () => api!.post('/auth/forgot-password', body: {'mobile': mobile}));
      if (err != null) return err;
    }
    pendingMobile = mobile;
    _pendingResetFlow = true;
    _resetCode = null;
    return null;
  }

  /// Reset step 2. The server checks the code together with the new password
  /// (step 3), so here the code is only kept; mock mode checks it right away.
  Future<String?> verifyResetCode(String code) async {
    if (!useApi && code != demoOtp) return 'otp_wrong';
    _resetCode = code;
    return null;
  }

  // API: POST /api/v1/auth/reset-password
  Future<String?> completePasswordReset(String newPassword) async {
    if (!useApi) {
      if (pendingMobile != null) _accounts[pendingMobile!] = newPassword;
      _pendingResetFlow = false;
      notifyListeners();
      return null;
    }
    final err = await _guard(() => api!.post('/auth/reset-password', body: {
          'mobile': pendingMobile,
          'code': _resetCode,
          'newPassword': newPassword,
        }));
    if (err == null) _pendingResetFlow = false;
    return err;
  }

  // API: POST /api/v1/auth/resend-otp (or forgot-password during a reset)
  Future<String?> resendOtp() async {
    if (!useApi) return null;
    return _guard(() => api!.post(
        _pendingResetFlow ? '/auth/forgot-password' : '/auth/resend-otp',
        body: {'mobile': pendingMobile}));
  }

  void logout() {
    final c = api;
    final rt = c?.refreshToken;
    _clearSession();
    notifyListeners();
    if (c != null && rt != null) {
      _fire(() => c.post('/auth/logout', body: {'refreshToken': rt}));
    }
  }

  // API: PATCH /api/v1/users/me
  Future<String?> updateProfile({
    required String name,
    String? email,
    required Governorate gov,
  }) async {
    final mail = (email == null || email.isEmpty) ? null : email;
    if (useApi) {
      final err = await _guard(() => api!.patch('/users/me', body: {
            'name': name,
            'email': mail,
            'governorateId': governorateIdOf(gov, governorates),
          }));
      if (err != null) return err;
    }
    user!
      ..name = name
      ..email = mail
      ..governorate = gov;
    notifyListeners();
    return null;
  }

  // API: POST /api/v1/users/me/change-password
  Future<String?> changePassword(String oldPw, String newPw) async {
    if (!useApi) {
      final m = user!.mobile;
      if (_accounts[m] != oldPw) return 'err_current_password';
      _accounts[m] = newPw;
      return null;
    }
    final err = await _guard(() => api!.post('/users/me/change-password',
        body: {'currentPassword': oldPw, 'newPassword': newPw}));
    if (err == null) {
      // Backend revokes all access and refresh tokens immediately via tokenVersion++.
      _clearSession();
      notifyListeners();
    }
    return err == 'err_login' ? 'err_current_password' : err;
  }

  Future<void> registerDeviceToken(String fcmToken) async {
    if (!useApi) return;
    final platform = kIsWeb
        ? 'web'
        : defaultTargetPlatform == TargetPlatform.iOS
            ? 'ios'
            : 'android';
    _fire(() => api!.post('/devices', body: {'fcmToken': fcmToken, 'platform': platform}));
  }

  // FR-UAM-08: deletion anonymises personal data. API: DELETE /users/me
  Future<String?> deleteAccount() async {
    if (useApi) {
      final err = await _guard(() => api!.delete('/users/me'));
      if (err != null) return err;
    } else {
      _accounts.remove(user!.mobile);
    }
    _clearSession();
    notifyListeners();
    return null;
  }

  // ------------------------------------------------------------------- data
  final List<Listing> listings = [];
  final List<MedRequest> requests = [];
  final List<AppNotification> notifications = [];

  /// Mock mode sorts by id; API mode keeps the server order (newest first).
  List<Listing> get myListings {
    final l = listings.where((l) => l.mine).toList();
    if (!useApi) l.sort(_byExpiryDesc);
    return l;
  }

  static int _byExpiryDesc(Listing a, Listing b) => b.id.compareTo(a.id);

  /// FR-LST-06: seekers only see approved listings.
  List<Listing> get searchable => listings
      .where((l) => !l.mine && l.status == ListingStatus.approved)
      .toList();

  // Mock appends new items (so reverse = newest first); the server already
  // sends the newest first.
  List<MedRequest> _ordered(Iterable<MedRequest> it) =>
      useApi ? it.toList() : it.toList().reversed.toList();

  List<MedRequest> get outgoing => _ordered(requests.where((r) => !r.incoming));

  List<MedRequest> get incoming => _ordered(requests.where((r) => r.incoming));

  int get activeOutgoingCount => outgoing.where((r) => r.isActive).length;

  int get unreadCount => notifications.where((n) => !n.read).length;

  int get pendingIncomingCount =>
      incoming.where((r) => r.status == RequestStatus.submitted).length;

  // Saved searches live only in memory for the MVP (alerts are Phase 2).
  final List<String> recentSearches = [];

  void rememberSearch(String q) {
    final s = q.trim();
    if (s.isEmpty) return;
    recentSearches
      ..remove(s)
      ..insert(0, s);
    if (recentSearches.length > 5) recentSearches.removeLast();
  }

  int _idSeq = 100;
  String _nextId(String p) => '$p${_idSeq++}';

  // ---------------------------------------------------------------- loading
  bool refreshing = false;
  Timer? _poll;

  @override
  void dispose() {
    _poll?.cancel();
    api?.close();
    super.dispose();
  }

  /// Reloads listings, requests, notifications and preferences from the API.
  /// Never throws; returns an error key when the server is unreachable.
  Future<String?> refresh() async {
    final c = api;
    if (c == null) {
      notifyListeners();
      return null;
    }
    if (!loggedIn && !isGuest) return null;
    while (refreshing) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
    refreshing = true;
    final err = await _guard(() async {
      await refreshReferenceData();
      final calls = <Future<dynamic>>[c.get('/listings/search')];
      if (loggedIn) {
        calls.addAll([
          c.get('/listings/mine'),
          c.get('/requests', query: {'role': 'seeker'}),
          c.get('/requests', query: {'role': 'donor'}),
          c.get('/notifications'),
          c.get('/users/me/notification-preferences'),
        ]);
      }
      final r = await Future.wait(calls);
      List<Map<String, dynamic>> rows(dynamic x) =>
          (x as List).cast<Map<String, dynamic>>();

      final byId = <String, Listing>{};
      final all = <Listing>[];
      if (loggedIn) {
        for (final j in rows(r[1])) {
          final l = listingFromJson(j, c, govs: governorates, partners: partners);
          byId[l.id] = l;
          all.add(l);
        }
      }
      for (final j in rows(r[0])) {
        final l = listingFromJson(j, c, govs: governorates, partners: partners);
        byId[l.id] = l;
        all.add(l);
      }
      listings
        ..clear()
        ..addAll(all);

      if (loggedIn) {
        requests
          ..clear()
          ..addAll([
            for (final j in [...rows(r[2]), ...rows(r[3])])
              requestFromJson(
                j,
                full: byId[j['listingId']],
                govs: governorates,
                partners: partners,
              ),
          ]);
        notifications
          ..clear()
          ..addAll(rows(r[4]).map(notificationFromJson));
        final p = r[5] as Map<String, dynamic>;
        prefPush = p['push'] == true;
        prefSms = p['sms'] == true;
        prefEmail = p['email'] == true;
      }
    });
    refreshing = false;
    notifyListeners();
    return err;
  }

  /// Full listing details (the request payload only has a short summary).
  Future<Listing?> fetchListing(String id) async {
    final c = api;
    if (c == null) {
      for (final l in listings) {
        if (l.id == id) return l;
      }
      return null;
    }
    try {
      return listingFromJson(
          await c.get('/listings/$id') as Map<String, dynamic>, c,
          govs: governorates, partners: partners);
    } on Exception {
      return null;
    }
  }

  Future<List<ReviewRecord>> fetchReviewHistory(String listingId) async {
    final c = api;
    if (c == null) return const [];
    try {
      final rows = await c.get('/reviews/$listingId/history') as List;
      return rows.cast<Map<String, dynamic>>().map(reviewRecordFromJson).toList();
    } on Exception {
      return const [];
    }
  }

  static String _ymd(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  // API: POST /api/v1/listings (multipart, 2-5 photos)
  Future<String?> addListing({
    String? catalogId,
    required String nameEn,
    required String nameAr,
    required String ingredient,
    required String strength,
    required String form,
    required int quantity,
    required DateTime expiry,
    String? batch,
    required String storage,
    required String pack,
    required Governorate gov,
    required String area,
    required Partner partner,
    required List<Uint8List> images,
    bool rx = false,
  }) async {
    if (useApi) {
      const types = ['FRONT', 'EXPIRY', 'SEAL', 'OTHER', 'OTHER'];
      return _apiCall(() => api!.postMultipart('/listings', fields: {
            if (catalogId != null)
              'catalogId': catalogId
            else ...{
              'nameEn': nameEn,
              'nameAr': nameAr,
              'activeIngredient': ingredient,
              'strength': strength,
              'dosageForm': form,
            },
            'quantity': '$quantity',
            'expiryDate': _ymd(expiry),
            'batchNo': ?batch,
            'storageCondition': storage,
            'packStatus': pack,
            'governorateId': '${governorateIdOf(gov, governorates)}',
            'area': area,
            'partnerId': partner.id,
            'rxRequired': '$rx',
            'declaration': 'true',
            'photoTypes': types.take(images.length).join(','),
          }, files: [
            for (var i = 0; i < images.length; i++)
              UploadFile('images', images[i], 'photo${i + 1}.jpg'),
          ]));
    }
    listings.add(Listing(
      id: _nextId('L'),
      nameEn: nameEn,
      nameAr: nameAr,
      ingredient: ingredient,
      strength: strength,
      form: form,
      quantity: quantity,
      expiry: expiry,
      batch: batch,
      storage: storage,
      pack: pack,
      governorate: gov,
      area: area,
      distanceKm: 0,
      status: ListingStatus.pendingReview,
      partner: partner,
      mine: true,
      images: images,
      rxRequired: rx,
    ));
    _notify('Your listing "$nameEn" was submitted and is pending review.',
        'تم إرسال إعلانك "$nameAr" وهو قيد المراجعة.');
    notifyListeners();
    return null;
  }

  // FR-LST-07: edit while Pending Review or Info Requested. API: PATCH /listings/{id}
  Future<String?> updateListing(Listing l,
      {required int quantity, String? batch}) async {
    if (useApi) {
      return _apiCall(() => api!
          .patch('/listings/${l.id}', body: {'quantity': quantity, 'batchNo': batch}));
    }
    l
      ..quantity = quantity
      ..batch = batch;
    notifyListeners();
    return null;
  }

  Future<String?> replaceListingImages(Listing l, List<Uint8List> images) async {
    if (images.length < kMinPhotos || images.length > kMaxPhotos) {
      return 'err_photo_count';
    }
    if (useApi) {
      const types = ['FRONT', 'EXPIRY', 'SEAL', 'OTHER', 'OTHER'];
      return _apiCall(() => api!.postMultipart('/listings/${l.id}/images', fields: {
            'replace': 'true',
            'photoTypes': types.take(images.length).join(','),
          }, files: [
            for (var i = 0; i < images.length; i++)
              UploadFile('images', images[i], 'photo${i + 1}.jpg'),
          ]));
    }
    l.images
      ..clear()
      ..addAll(images);
    notifyListeners();
    return null;
  }

  Future<String?> resubmitListing(Listing l) async {
    if (useApi) {
      return _apiCall(() => api!.patch('/listings/${l.id}', body: {'resubmit': true}));
    }
    l.status = ListingStatus.pendingReview;
    notifyListeners();
    return null;
  }

  Future<String?> withdrawListing(Listing l) async {
    if (useApi) {
      return _apiCall(
          () => api!.patch('/listings/${l.id}', body: {'status': 'WITHDRAWN'}));
    }
    l.status = ListingStatus.withdrawn;
    for (final r in requests.where((r) => r.listing == l && r.isActive)) {
      r.status = RequestStatus.cancelled;
    }
    _notify('Listing "${l.nameEn}" was withdrawn.',
        'تم سحب الإعلان "${l.nameAr}".');
    notifyListeners();
    return null;
  }

  // --------------------------------------------------------------- requests
  // API: POST /api/v1/requests (multipart, optional prescription)
  Future<String?> submitRequest({
    required Listing listing,
    required int quantity,
    required Partner partner,
    required bool hasPrescription,
    Uint8List? prescription,
  }) async {
    if (useApi) {
      return _apiCall(() => api!.postMultipart('/requests', fields: {
            'listingId': listing.id,
            'quantity': '$quantity',
            'partnerId': partner.id,
          }, files: [
            if (prescription != null)
              UploadFile('prescription', prescription, 'prescription.jpg'),
          ]));
    }
    if (activeOutgoingCount >= kMaxActiveRequests) return 'err_request_limit';
    if (listing.rxRequired && !hasPrescription) return 'err_rx_required';
    if (quantity < 1 || quantity > listing.quantity) return 'err_quantity';
    requests.add(MedRequest(
      id: _nextId('R'),
      listing: listing,
      quantity: quantity,
      partner: partner,
      status: RequestStatus.submitted,
      createdAt: DateTime.now(),
      incoming: false,
      otherParty: 'Donor',
      code: _code(),
      hasPrescription: hasPrescription,
    ));
    _notify('Request for "${listing.nameEn}" submitted. The donor has 48 hours to respond.',
        'تم إرسال طلبك لـ "${listing.nameAr}". أمام المتبرع 48 ساعة للرد.');
    notifyListeners();
    return null;
  }

  // API: PATCH /api/v1/requests/{id}  {action: ACCEPT | DECLINE}
  Future<String?> respondToRequest(MedRequest r, {required bool accept}) async {
    if (useApi) {
      return _apiCall(() => api!.patch('/requests/${r.id}',
          body: {'action': accept ? 'ACCEPT' : 'DECLINE'}));
    }
    if (accept) {
      r.status = RequestStatus.awaitingDropoff;
      r.listing.status = ListingStatus.reserved;
      _notify(
          'You accepted a request for "${r.listing.nameEn}". Drop it at ${r.partner.nameEn} within 7 days.',
          'قبلت طلباً على "${r.listing.nameAr}". سلّمه في ${r.partner.nameAr} خلال 7 أيام.');
    } else {
      r.status = RequestStatus.declined;
      _notify('You declined a request for "${r.listing.nameEn}".',
          'رفضت طلباً على "${r.listing.nameAr}".');
    }
    notifyListeners();
    return null;
  }

  // API: PATCH /api/v1/requests/{id}  {action: CANCEL, reason}
  Future<String?> cancelRequest(MedRequest r, String reason) async {
    if (useApi) {
      return _apiCall(() => api!
          .patch('/requests/${r.id}', body: {'action': 'CANCEL', 'reason': reason}));
    }
    r.status = RequestStatus.cancelled;
    r.cancelReason = reason;
    if (r.listing.status == ListingStatus.reserved) {
      r.listing.status = ListingStatus.approved; // reserved qty released
    }
    _notify('Request for "${r.listing.nameEn}" was cancelled.',
        'تم إلغاء الطلب على "${r.listing.nameAr}".');
    notifyListeners();
    return null;
  }

  // ----------------------------------------------------------- notifications
  void _notify(String en, String ar, {bool mandatory = false}) {
    notifications.insert(
      0,
      AppNotification(
        id: _nextId('N'),
        en: en,
        ar: ar,
        time: DateTime.now(),
        mandatory: mandatory,
      ),
    );
  }

  void markRead(AppNotification n) {
    if (n.read) return;
    n.read = true;
    notifyListeners();
    if (useApi) _fire(() => api!.patch('/notifications/${n.id}/read'));
  }

  void markAllRead() {
    for (final n in notifications) {
      n.read = true;
    }
    notifyListeners();
    if (useApi) _fire(() => api!.post('/notifications/read-all'));
  }

  // FR-NTF-03: preferences per channel; mandatory safety ones stay on.
  bool prefPush = true;
  bool prefEmail = false;
  bool prefSms = true;

  void setPref({bool? push, bool? email, bool? sms}) {
    if (push != null) prefPush = push;
    if (email != null) prefEmail = email;
    if (sms != null) prefSms = sms;
    notifyListeners();
    if (useApi) {
      _fire(() => api!.put('/users/me/notification-preferences',
          body: {'push': prefPush, 'sms': prefSms, 'email': prefEmail}));
    }
  }

  // ------------------------------------------------------------------ report
  // API: POST /api/v1/reports (FR-TRS-01)
  Future<String?> submitReport({
    required String targetType,
    required String targetId,
    required String category,
    required String text,
  }) async {
    if (useApi) {
      return _guard(() => api!.post('/reports', body: {
            'targetType': targetType,
            'targetId': targetId,
            'category': category,
            'description': text,
          }));
    }
    _notify('Your report was sent to the moderation queue.',
        'تم إرسال بلاغك إلى قائمة المراجعة.');
    notifyListeners();
    return null;
  }

  // ------------------------------------------------------------- demo helper
  /// Moves the demo data one step forward (what the reviewer / partner
  /// portals would do). API mode asks the server: POST /demo/advance.
  Future<String?> demoAdvance() async {
    if (useApi) return _apiCall(() => api!.post('/demo/advance'));
    for (final l in listings.where((l) => l.mine)) {
      if (l.status == ListingStatus.pendingReview) {
        l.status = ListingStatus.approved;
        _notify('Your listing "${l.nameEn}" was approved and is now visible.',
            'تمت الموافقة على إعلانك "${l.nameAr}" وأصبح ظاهراً للجميع.');
      }
    }
    for (final r in requests.where((r) => r.isActive)) {
      switch (r.status) {
        case RequestStatus.submitted:
          if (!r.incoming) {
            r.status = RequestStatus.awaitingDropoff;
            _notify('Donor accepted your request for "${r.listing.nameEn}".',
                'قَبِل المتبرع طلبك على "${r.listing.nameAr}".');
          }
          break;
        case RequestStatus.accepted:
        case RequestStatus.awaitingDropoff:
          r.status = RequestStatus.readyForCollection;
          _notify('"${r.listing.nameEn}" is ready for collection at ${r.partner.nameEn}.',
              '"${r.listing.nameAr}" جاهز للاستلام من ${r.partner.nameAr}.');
          break;
        case RequestStatus.readyForCollection:
          r.status = RequestStatus.completed;
          r.listing.status = ListingStatus.completed;
          _notify('Handover of "${r.listing.nameEn}" completed. Thank you!',
              'تم تسليم "${r.listing.nameAr}" بنجاح. شكراً لك!');
          break;
        default:
          break;
      }
    }
    notifyListeners();
    return null;
  }

  // -------------------------------------------------------------------- misc
  String _code() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    final rnd = Random();
    return List.generate(6, (_) => chars[rnd.nextInt(chars.length)]).join();
  }
}

/// Makes [AppState] available to the whole widget tree.
class AppScope extends InheritedNotifier<AppState> {
  const AppScope({super.key, required AppState state, required super.child})
      : super(notifier: state);

  static AppState of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<AppScope>()!.notifier!;
}

extension AppContext on BuildContext {
  AppState get app => AppScope.of(this);
  String t(String key, [Map<String, String> args = const {}]) =>
      app.t(key, args);
  bool get isAr => app.isAr;
}

/// Helper for status labels so screens stay short.
String listingStatusKey(ListingStatus s) => 'ls_${s.name}';
String requestStatusKey(RequestStatus s) => 'rs_${s.name}';

String shortDate(DateTime d) => formatDate(d);
