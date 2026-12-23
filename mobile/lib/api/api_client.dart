import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

/// Error returned by the backend: `{code, message, details?}`.
/// The app translates by [code] (see [errorKeyFor]), never by [message].
class ApiException implements Exception {
  ApiException(this.status, this.code, this.message, [this.details]);

  final int status;
  final String code;
  final String message;
  final Object? details;

  /// Extra data some errors carry, e.g. `attemptsLeft` on a wrong OTP.
  int? get attemptsLeft =>
      details is Map ? (details as Map)['attemptsLeft'] as int? : null;

  @override
  String toString() => 'ApiException($status $code: $message)';
}

/// A file to upload as multipart.
class UploadFile {
  const UploadFile(this.field, this.bytes, this.filename);
  final String field;
  final Uint8List bytes;
  final String filename;
}

/// Thin REST client for `/api/v1`: JSON + multipart, bearer token, and
/// automatic refresh-token rotation on an expired access token.
class ApiClient {
  ApiClient({required String baseUrl, http.Client? client})
      : baseUrl = baseUrl.replaceAll(RegExp(r'/+$'), ''),
        _http = client ?? http.Client();

  /// Compile-time switch: `--dart-define=API_URL=http://localhost:3000`.
  /// Returns null when not set, which keeps the app in offline demo mode.
  static ApiClient? fromEnvironment() {
    const url = String.fromEnvironment('API_URL');
    return url.isEmpty ? null : ApiClient(baseUrl: url);
  }

  String baseUrl;
  final http.Client _http;
  static const _timeout = Duration(seconds: 20);

  Future<bool> checkHealth() async {
    try {
      final res = await _http.get(Uri.parse('$baseUrl/health')).timeout(const Duration(seconds: 5));
      return res.statusCode == 200;
    } catch (_) {
      return false;
    }
  }

  String? accessToken;
  String? refreshToken;
  int _sessionEpoch = 0;

  /// Called when the refresh token is rejected: the session is over.
  void Function()? onSessionExpired;

  /// Called whenever access/refresh tokens are set or rotated.
  void Function(String accessToken, String refreshToken)? onTokensUpdated;

  Future<bool>? _refreshing;

  void setTokens(String access, String refresh) {
    _sessionEpoch += 1;
    accessToken = access;
    refreshToken = refresh;
    onTokensUpdated?.call(access, refresh);
  }

  /// Invalidates any in-flight refresh and clears local tokens immediately.
  void clearTokens() {
    _sessionEpoch += 1;
    accessToken = null;
    refreshToken = null;
    _refreshing = null;
  }

  Uri _uri(String path, [Map<String, String?>? query]) {
    final q = <String, String>{
      for (final e in (query ?? const {}).entries)
        if (e.value != null && e.value!.isNotEmpty) e.key: e.value!,
    };
    return Uri.parse('$baseUrl/api/v1$path')
        .replace(queryParameters: q.isEmpty ? null : q);
  }

  /// Turns a photo URL from the API into an absolute URL.
  String absoluteUrl(String url) => url.startsWith('http') ? url : '$baseUrl$url';

  // ------------------------------------------------------------------ verbs
  Future<dynamic> get(String path, {Map<String, String?>? query}) =>
      _send((h) => _http.get(_uri(path, query), headers: h));

  Future<dynamic> post(String path, {Object? body}) => _send((h) => _http.post(
        _uri(path),
        headers: {...h, 'Content-Type': 'application/json'},
        body: body == null ? null : jsonEncode(body),
      ));

  Future<dynamic> patch(String path, {Object? body}) => _send((h) => _http.patch(
        _uri(path),
        headers: {...h, 'Content-Type': 'application/json'},
        body: body == null ? null : jsonEncode(body),
      ));

  Future<dynamic> put(String path, {Object? body}) => _send((h) => _http.put(
        _uri(path),
        headers: {...h, 'Content-Type': 'application/json'},
        body: body == null ? null : jsonEncode(body),
      ));

  Future<dynamic> delete(String path) =>
      _send((h) => _http.delete(_uri(path), headers: h));

  Future<dynamic> postMultipart(
    String path, {
    required Map<String, String> fields,
    List<UploadFile> files = const [],
  }) =>
      _send((h) async {
        // A MultipartRequest can only be sent once, so build it on every try.
        final req = http.MultipartRequest('POST', _uri(path))
          ..headers.addAll(h)
          ..fields.addAll(fields);
        for (final f in files) {
          req.files.add(http.MultipartFile.fromBytes(f.field, f.bytes,
              filename: f.filename));
        }
        return http.Response.fromStream(await _http.send(req));
      });

  // --------------------------------------------------------------- plumbing
  Future<dynamic> _send(
    Future<http.Response> Function(Map<String, String> headers) doSend,
  ) async {
    Future<http.Response> once() => doSend({
          'Accept': 'application/json',
          if (accessToken != null) 'Authorization': 'Bearer $accessToken',
        }).timeout(_timeout);

    var res = await once();
    if (res.statusCode == 401 &&
        refreshToken != null &&
        _codeOf(res) == 'ERR_TOKEN_INVALID') {
      if (await _refresh()) {
        res = await once();
      }
    }
    return _decode(res);
  }

  /// One refresh at a time. Refresh tokens rotate, so a second parallel
  /// refresh would use an already-revoked token and log the user out.
  /// Tracks [_sessionEpoch] so an in-flight refresh can never restore a
  /// logged-out or password-changed session.
  Future<bool> _refresh() {
    if (_refreshing != null) return _refreshing!;
    final epoch = _sessionEpoch;
    final currentRefresh = refreshToken;
    if (currentRefresh == null) return Future.value(false);
    final fut = _doRefresh(epoch, currentRefresh);
    _refreshing = fut;
    return fut.whenComplete(() {
      if (identical(_refreshing, fut)) _refreshing = null;
    });
  }

  Future<bool> _doRefresh(int epoch, String currentRefresh) async {
    try {
      final res = await _http
          .post(
            _uri('/auth/refresh'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'refreshToken': currentRefresh}),
          )
          .timeout(_timeout);
      if (epoch != _sessionEpoch || refreshToken == null) {
        return false;
      }
      if (res.statusCode == 200) {
        final j = jsonDecode(res.body) as Map<String, dynamic>;
        final nextAccess = j['accessToken'] as String;
        final nextRefresh = j['refreshToken'] as String;
        if (epoch != _sessionEpoch || refreshToken == null) {
          return false;
        }
        accessToken = nextAccess;
        refreshToken = nextRefresh;
        onTokensUpdated?.call(nextAccess, nextRefresh);
        return true;
      }
    } on Exception {
      // Network trouble: keep the session, the caller reports the error.
      return false;
    }
    if (epoch != _sessionEpoch) return false;
    clearTokens();
    onSessionExpired?.call();
    return false;
  }

  String? _codeOf(http.Response res) {
    try {
      final j = jsonDecode(res.body);
      return j is Map ? j['code'] as String? : null;
    } on FormatException {
      return null;
    }
  }

  dynamic _decode(http.Response res) {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      if (res.body.isEmpty) return null;
      return jsonDecode(utf8.decode(res.bodyBytes));
    }
    try {
      final j = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
      throw ApiException(res.statusCode, '${j['code'] ?? 'ERR_INTERNAL'}',
          '${j['message'] ?? ''}', j['details']);
    } on FormatException {
      throw ApiException(res.statusCode, 'ERR_INTERNAL', res.reasonPhrase ?? '');
    }
  }

  void close() => _http.close();
}

/// Maps a server error code to a translation key in `strings.dart`.
String errorKeyFor(String code) => switch (code) {
      'ERR_OTP_INVALID' => 'otp_wrong',
      'ERR_OTP_EXPIRED' => 'otp_expired',
      'ERR_OTP_ATTEMPTS' => 'otp_locked',
      'ERR_OTP_RESEND_WAIT' => 'err_resend_wait',
      'ERR_MOBILE_EXISTS' => 'err_mobile_exists',
      'ERR_MOBILE_INVALID' => 'err_mobile',
      'ERR_PASSWORD_WEAK' => 'err_password',
      'ERR_POLICY_REQUIRED' => 'err_accept_policies',
      'ERR_INVALID_CREDENTIALS' => 'err_login',
      'ERR_ACCOUNT_BLOCKED' => 'err_blocked',
      'ERR_ACCOUNT_SUSPENDED' => 'err_suspended',
      'ERR_PARTNER_INVALID' => 'err_partner_inactive',
      'ERR_LICENSE_EXPIRED' => 'err_partner_inactive',
      'ERR_RATE_LIMIT' => 'err_rate_limit',
      'ERR_EMAIL_INVALID' => 'err_email',
      'ERR_EMAIL_EXISTS' => 'err_email_exists',
      'ERR_EXPIRY_TOO_SOON' => 'err_expiry_server',
      'ERR_EXPIRY_INVALID' => 'err_expiry_missing',
      'ERR_RESTRICTED_MEDICINE' => 'err_restricted',
      'ERR_PHOTO_COUNT' => 'err_photo_count',
      'ERR_PHOTO_TOO_LARGE' => 'photo_too_big',
      'ERR_IMAGE_INVALID' => 'err_image_invalid',
      'ERR_DECLARATION_REQUIRED' => 'err_declaration',
      'ERR_LISTING_LOCKED' => 'err_listing_locked',
      'ERR_REQUEST_LIMIT' => 'err_request_limit',
      'ERR_RX_REQUIRED' => 'err_rx_required',
      'ERR_QUANTITY' => 'err_quantity',
      'ERR_DUPLICATE_REQUEST' => 'err_duplicate_request',
      'ERR_OWN_LISTING' => 'err_own_listing',
      'ERR_INSUFFICIENT_STOCK' => 'err_insufficient_stock',
      'ERR_REQUEST_EXPIRED' => 'err_request_expired',
      'ERR_REQUEST_STATE' => 'err_request_state',
      'ERR_LISTING_UNAVAILABLE' => 'err_not_found',
      'ERR_NOT_FOUND' => 'err_not_found',
      'ERR_FORBIDDEN' => 'err_forbidden',
      'ERR_UNAUTHORIZED' ||
      'ERR_TOKEN_INVALID' ||
      'ERR_REFRESH_INVALID' =>
        'err_session',
      'ERR_VALIDATION' => 'err_validation',
      _ => 'err_generic',
    };
