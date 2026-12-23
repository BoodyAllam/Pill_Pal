import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class StoredSession {
  const StoredSession({
    required this.accessToken,
    required this.refreshToken,
  });

  final String accessToken;
  final String refreshToken;

  Map<String, dynamic> toJson() => {
        'accessToken': accessToken,
        'refreshToken': refreshToken,
      };

  static StoredSession? fromJsonString(String? raw) {
    if (raw == null || raw.isEmpty) return null;
    try {
      final j = jsonDecode(raw);
      if (j is! Map) return null;
      final at = j['accessToken'];
      final rt = j['refreshToken'];
      if (at is! String || rt is! String || at.isEmpty || rt.isEmpty) return null;
      return StoredSession(accessToken: at, refreshToken: rt);
    } catch (_) {
      return null;
    }
  }
}

/// Abstract token persistence seam so tests run cleanly in memory while
/// mobile/desktop/web use [SecureSessionStore].
abstract class SessionStore {
  Future<StoredSession?> read();
  Future<void> write(StoredSession session);
  Future<void> clear();
}

class MemorySessionStore implements SessionStore {
  StoredSession? _value;

  @override
  Future<StoredSession?> read() async => _value;

  @override
  Future<void> write(StoredSession session) async {
    _value = session;
  }

  @override
  Future<void> clear() async {
    _value = null;
  }
}

/// Encrypted token storage backed by `flutter_secure_storage`.
class SecureSessionStore implements SessionStore {
  SecureSessionStore({FlutterSecureStorage? storage})
      : _storage = storage ?? const FlutterSecureStorage();

  static const _key = 'pillpal_auth_session_v1';
  final FlutterSecureStorage _storage;

  @override
  Future<StoredSession?> read() async {
    try {
      final raw = await _storage.read(key: _key);
      return StoredSession.fromJsonString(raw);
    } on MissingPluginException {
      return null;
    } on PlatformException {
      return null;
    }
  }

  @override
  Future<void> write(StoredSession session) async {
    try {
      await _storage.write(key: _key, value: jsonEncode(session.toJson()));
    } on MissingPluginException {
      // Ignore in headless tests without platform channel bindings.
    } on PlatformException {
      // Ignore transient keystore errors; in-memory tokens remain active.
    }
  }

  @override
  Future<void> clear() async {
    try {
      await _storage.delete(key: _key);
    } on MissingPluginException {
      // Ignore in headless tests.
    } on PlatformException {
      // Ignore keystore deletion errors.
    }
  }
}
