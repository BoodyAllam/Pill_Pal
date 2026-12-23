import 'data.dart';

int levenshtein(String a, String b) {
  if (a == b) return 0;
  if (a.isEmpty) return b.length;
  if (b.isEmpty) return a.length;
  var prev = List<int>.generate(b.length + 1, (i) => i);
  for (var i = 1; i <= a.length; i++) {
    final curr = List<int>.filled(b.length + 1, 0);
    curr[0] = i;
    for (var j = 1; j <= b.length; j++) {
      final cost = a[i - 1] == b[j - 1] ? 0 : 1;
      final del = prev[j] + 1;
      final ins = curr[j - 1] + 1;
      final sub = prev[j - 1] + cost;
      var best = del < ins ? del : ins;
      if (sub < best) best = sub;
      curr[j] = best;
    }
    prev = curr;
  }
  return prev[b.length];
}

/// FR-SRC-01: fuzzy match, misspellings within edit distance 2 still match.
bool fuzzyMatch(String query, Iterable<String> fields) {
  final q = query.trim().toLowerCase();
  if (q.isEmpty) return true;
  for (final field in fields) {
    final f = field.toLowerCase();
    if (f.contains(q)) return true;
    for (final word in f.split(RegExp(r'[\s/\-]+'))) {
      if (word.isEmpty) continue;
      if (q.length >= 4 && levenshtein(q, word) <= 2) return true;
      if (q.length >= 4 && word.length > q.length) {
        if (levenshtein(q, word.substring(0, q.length)) <= 1) return true;
      }
    }
  }
  return false;
}

/// FR-SRC-03: distance is displayed rounded to 0.5 km.
String formatDistance(double km) {
  final r = (km * 2).round() / 2;
  return r == r.roundToDouble() ? '${r.round()}' : r.toStringAsFixed(1);
}

String formatDate(DateTime d) =>
    '${d.day.toString().padLeft(2, '0')}/${d.month.toString().padLeft(2, '0')}/${d.year}';

String formatDateTime(DateTime d) =>
    '${formatDate(d)} ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

bool isRestrictedName(String name) {
  final n = name.toLowerCase();
  return kRestrictedKeywords.any(n.contains);
}

/// Egyptian mobile number: 01XXXXXXXXX.
bool isValidMobile(String v) => RegExp(r'^01[0125]\d{8}$').hasMatch(v.trim());

bool isValidEmail(String v) =>
    RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(v.trim());

/// FR-UAM: at least 8 characters, one letter and one number.
bool isValidPassword(String v) =>
    v.length >= 8 && RegExp(r'[A-Za-z]').hasMatch(v) && RegExp(r'\d').hasMatch(v);
