import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Local persistence: session token, appearance, passcode, cached config.
/// The PhooSar session token is stored on-device only (app-private storage).
///
/// Every accessor is null-safe: if SharedPreferences fails to initialise
/// (seen on some budget devices), the app still opens with defaults
/// instead of dying on the splash screen.
class Store {
  static SharedPreferences? _prefs;

  static Future<void> init() async {
    try {
      _prefs = await SharedPreferences.getInstance()
          .timeout(const Duration(seconds: 5));
    } catch (_) {
      _prefs = null;
    }
  }

  static String? _get(String key) {
    try {
      return _prefs?.getString(key);
    } catch (_) {
      return null;
    }
  }

  static Future<void> _set(String key, String? value) async {
    try {
      if (value == null) {
        await _prefs?.remove(key);
      } else {
        await _prefs?.setString(key, value);
      }
    } catch (_) {
      // Persistence is best-effort; never crash the UI over it.
    }
  }

  // --- PhooSar session ---
  static String? get token => _get('phoosar_token');
  static Future<void> setToken(String? v) => _set('phoosar_token', v);

  // --- Appearance ---
  static String get themeMode => _get('theme_mode') ?? 'auto';
  static Future<void> setThemeMode(String v) => _set('theme_mode', v);
  static String get accent => _get('accent') ?? 'graphite';
  static Future<void> setAccent(String v) => _set('accent', v);

  // --- Passcode (salted SHA-256, never stored in plain text) ---
  static bool get hasPasscode => _get('passcode_hash') != null;
  static Future<void> setPasscode(String pin) async {
    final salt = DateTime.now().microsecondsSinceEpoch.toString();
    await _set('passcode_salt', salt);
    await _set('passcode_hash', _hash(salt, pin));
  }

  static Future<void> clearPasscode() async {
    await _set('passcode_hash', null);
    await _set('passcode_salt', null);
  }

  static bool checkPasscode(String pin) {
    final salt = _get('passcode_salt') ?? '';
    final hash = _get('passcode_hash');
    return hash != null && hash == _hash(salt, pin);
  }

  static String _hash(String salt, String pin) =>
      sha256.convert(utf8.encode('$salt:$pin')).toString();

  // --- News "Added" channels (chat ids the user added to News) ---
  static List<int> get newsAddedChannelIds {
    final raw = _get('news_added_channels');
    if (raw == null || raw.isEmpty) return const [];
    return raw
        .split(',')
        .map((e) => int.tryParse(e.trim()) ?? 0)
        .where((id) => id != 0)
        .toList();
  }

  static Future<void> setNewsAddedChannelIds(List<int> ids) =>
      _set('news_added_channels', ids.join(','));

  // --- Appearance extras / accessibility / power ---
  static String get wallpaper => _get('wallpaper') ?? 'default';
  static Future<void> setWallpaper(String v) => _set('wallpaper', v);
  static double get fontScale =>
      double.tryParse(_get('font_scale') ?? '') ?? 1.0;
  static Future<void> setFontScale(double v) => _set('font_scale', '$v');
  static bool get nightSchedule => _get('night_schedule') == '1';
  static Future<void> setNightSchedule(bool v) =>
      _set('night_schedule', v ? '1' : '0');
  static bool get reduceMotion => _get('reduce_motion') == '1';
  static Future<void> setReduceMotion(bool v) =>
      _set('reduce_motion', v ? '1' : '0');
  static bool get powerSaving => _get('power_saving') == '1';
  static Future<void> setPowerSaving(bool v) =>
      _set('power_saving', v ? '1' : '0');

  // --- Auto-download (default OFF everywhere incl. group/channel media;
  // TDLib applies per network type, so off = tap-to-download) ---
  static bool get autoDlPhotos => _get('autodl_photos') == '1';
  static bool get autoDlVideos => _get('autodl_videos') == '1';
  static bool get autoDlFiles => _get('autodl_files') == '1';
  static Future<void> setAutoDl({bool? photos, bool? videos, bool? files}) async {
    if (photos != null) await _set('autodl_photos', photos ? '1' : '0');
    if (videos != null) await _set('autodl_videos', videos ? '1' : '0');
    if (files != null) await _set('autodl_files', files ? '1' : '0');
  }

  // --- Quick replies (local templates, newline separated) ---
  static List<String> get quickReplies {
    final raw = _get('quick_replies');
    if (raw == null || raw.isEmpty) {
      return const ['ဟုတ်ကဲ့', 'ကျေးဇူးတင်ပါတယ်', 'ခဏစောင့်ပါ', 'ပြီးရင် ပြန်ပြောမယ်'];
    }
    return raw.split('\n').where((e) => e.isNotEmpty).toList();
  }

  static Future<void> setQuickReplies(List<String> v) =>
      _set('quick_replies', v.join('\n'));

  // --- Multi-account (local account slots) ---
  static List<String> get accounts {
    final raw = _get('tg_accounts');
    if (raw == null || raw.isEmpty) return const ['main'];
    return raw.split(',').where((e) => e.isNotEmpty).toList();
  }

  static Future<void> setAccounts(List<String> v) =>
      _set('tg_accounts', v.join(','));
  static String get activeAccount => _get('tg_active_account') ?? 'main';
  static Future<void> setActiveAccount(String v) =>
      _set('tg_active_account', v);

  // --- Remote config cache (last good copy, used offline) ---
  static String? get cachedConfig => _get('remote_config');
  static Future<void> setCachedConfig(String v) => _set('remote_config', v);
}
