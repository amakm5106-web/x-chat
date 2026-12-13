import 'dart:convert';

import 'package:http/http.dart' as http;

import 'store.dart';

/// Server-driven configuration.
///
/// On every launch the app fetches [configUrl] so server-side changes
/// (announcements, feature flags, maintenance mode, update prompts)
/// reach installed apps without a reinstall. If the endpoint is missing
/// or unreachable, the last cached copy (or built-in defaults) is used —
/// the app never blocks on config.
///
/// Expected JSON (all fields optional):
/// {
///   "announcement": "စာသား",
///   "maintenance": false,
///   "maintenanceMessage": "...",
///   "features": {"phoosar": true, "news": true, "chats": true, "contacts": true},
///   "latestVersion": "1.1.0",
///   "minVersion": "1.0.0",
///   "apkUrl": "https://.../xchat.apk",
///   "updateNotes": "..."
/// }
/// See server/app-config-endpoint.js for the matching Worker snippet.
class RemoteConfig {
  static const String appVersion = '1.4.1';
  /// Primary gateway first, origin as fallback. The config payload may
  /// also carry "apiBase" to move the API without a reinstall.
  static const List<String> configUrls = [
    'https://phoosar-api-mm.vercel.app/app/config',
    'https://phoosar-api.primren685.workers.dev/app/config',
  ];

  final String announcement;
  final bool maintenance;
  final String maintenanceMessage;
  final Map<String, bool> features;
  final String latestVersion;
  final String minVersion;
  final String apkUrl;
  final String updateNotes;
  final String apiBase;

  const RemoteConfig({
    this.announcement = '',
    this.maintenance = false,
    this.maintenanceMessage = '',
    this.features = const {},
    this.latestVersion = '',
    this.minVersion = '',
    this.apkUrl = '',
    this.updateNotes = '',
    this.apiBase = '',
  });

  bool feature(String name) => features[name] ?? true;
  bool get updateAvailable =>
      latestVersion.isNotEmpty &&
      compareVersions(latestVersion, appVersion) > 0;
  bool get updateRequired =>
      minVersion.isNotEmpty && compareVersions(minVersion, appVersion) > 0;

  factory RemoteConfig.fromJson(Map<String, dynamic> j) {
    final rawFeatures = j['features'];
    final features = <String, bool>{};
    if (rawFeatures is Map) {
      rawFeatures.forEach((k, v) {
        if (v is bool) features['$k'] = v;
      });
    }
    // Accept camelCase (documented) and snake_case aliases defensively.
    String s(String k, [String? alias]) {
      if (j[k] is String) return j[k] as String;
      if (alias != null && j[alias] is String) return j[alias] as String;
      return '';
    }

    return RemoteConfig(
      announcement: s('announcement'),
      maintenance: j['maintenance'] == true,
      maintenanceMessage: s('maintenanceMessage', 'maintenance_message'),
      features: features,
      latestVersion: s('latestVersion', 'latest_version'),
      minVersion: s('minVersion', 'min_version'),
      apkUrl: s('apkUrl', 'apk_url'),
      updateNotes: s('updateNotes', 'update_notes'),
      apiBase: s('apiBase', 'api_base'),
    );
  }

  static RemoteConfig fromCache() {
    final raw = Store.cachedConfig;
    if (raw == null) return const RemoteConfig();
    try {
      final decoded = jsonDecode(raw);
      if (decoded is Map<String, dynamic>)
        return RemoteConfig.fromJson(decoded);
    } catch (_) {
      // Corrupt cache: fall back to defaults.
    }
    return const RemoteConfig();
  }

  static Future<RemoteConfig> fetch() async {
    for (final url in configUrls) {
      try {
        final res = await http
            .get(
              Uri.parse('$url?v=$appVersion'),
              headers: const {'Cache-Control': 'no-cache'},
            )
            .timeout(const Duration(seconds: 8));
        if (res.statusCode == 200) {
          final decoded = jsonDecode(utf8.decode(res.bodyBytes));
          if (decoded is Map<String, dynamic>) {
            await Store.setCachedConfig(jsonEncode(decoded));
            return RemoteConfig.fromJson(decoded);
          }
        }
      } catch (_) {
        // Try the next base; offline keeps cached/default config.
      }
    }
    return fromCache();
  }
}

/// Returns >0 when [a] is newer than [b], <0 when older, 0 when equal.
/// Tolerates junk input (missing parts count as 0).
int compareVersions(String a, String b) {
  List<int> parts(String v) => v
      .split('.')
      .map((p) => int.tryParse(p.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0)
      .toList();
  final pa = parts(a);
  final pb = parts(b);
  final len = pa.length > pb.length ? pa.length : pb.length;
  for (var i = 0; i < len; i++) {
    final x = i < pa.length ? pa[i] : 0;
    final y = i < pb.length ? pb[i] : 0;
    if (x != y) return x.compareTo(y);
  }
  return 0;
}
