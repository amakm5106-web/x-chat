import 'dart:convert';

import 'package:http/http.dart' as http;

import 'store.dart';

/// PhooSar API client — the same backend the webapp's ဖူးစာ tab uses.
/// Auth: POST /auth/code/start -> open the bot deep link -> long-poll
/// GET /auth/code/poll until the bot confirms -> Bearer session token.
class ApiException implements Exception {
  final String message;
  final int status;
  ApiException(this.message, this.status);
  @override
  String toString() => message;
}

class CardProfile {
  final int id;
  final String nickname;
  final String firstName;
  final String ageRange;
  final String region;
  final String bio;
  final String? photoUrl;
  final bool vip;
  final String username; // only present for matched partners
  final String tgLink;

  const CardProfile({
    required this.id,
    this.nickname = '',
    this.firstName = '',
    this.ageRange = '',
    this.region = '',
    this.bio = '',
    this.photoUrl,
    this.vip = false,
    this.username = '',
    this.tgLink = '',
  });

  String get displayName => nickname.isNotEmpty
      ? nickname
      : (firstName.isNotEmpty ? firstName : 'အမည် မရှိ');

  factory CardProfile.fromJson(Map<String, dynamic> j) => CardProfile(
    id: (j['id'] as num?)?.toInt() ?? 0,
    nickname: '${j['nickname'] ?? ''}',
    firstName: '${j['firstName'] ?? ''}',
    ageRange: '${j['ageRange'] ?? ''}',
    region: '${j['region'] ?? ''}',
    bio: '${j['bio'] ?? ''}',
    photoUrl: j['photoUrl'] as String?,
    vip: j['vip'] == true,
    username: '${j['username'] ?? ''}',
    tgLink: '${j['tgLink'] ?? ''}',
  );
}

class MeProfile extends CardProfile {
  final String gender;
  final int ageRank;
  final String locationAddress;
  final bool profileComplete;
  final bool deleted;

  const MeProfile({
    required super.id,
    super.nickname,
    super.firstName,
    super.ageRange,
    super.region,
    super.bio,
    super.photoUrl,
    super.vip,
    super.username,
    super.tgLink,
    this.gender = '',
    this.ageRank = 0,
    this.locationAddress = '',
    this.profileComplete = false,
    this.deleted = false,
  });

  factory MeProfile.fromJson(Map<String, dynamic> j) {
    final base = CardProfile.fromJson(j);
    return MeProfile(
      id: base.id,
      nickname: base.nickname,
      firstName: base.firstName,
      ageRange: base.ageRange,
      region: base.region,
      bio: base.bio,
      photoUrl: base.photoUrl,
      vip: base.vip,
      username: base.username,
      tgLink: base.tgLink,
      gender: '${j['gender'] ?? ''}',
      ageRank: (j['ageRank'] as num?)?.toInt() ?? 0,
      locationAddress: '${j['locationAddress'] ?? ''}',
      profileComplete: j['profileComplete'] == true,
      deleted: j['deleted'] == true,
    );
  }
}

class MatchItem {
  final String id;
  final CardProfile partner;
  const MatchItem(this.id, this.partner);
}

class ChatMessage {
  final String id;
  final bool mine;
  final String text;
  final double createdAt;
  const ChatMessage(this.id, this.mine, this.text, this.createdAt);
}

class Bootstrap {
  final MeProfile? me;
  final List<CardProfile> discover;
  final int likesIncoming;
  final List<MatchItem> matches;
  final String queueStatus;
  const Bootstrap(
    this.me,
    this.discover,
    this.likesIncoming,
    this.matches,
    this.queueStatus,
  );
}

class PhooSarApi {
  /// Primary gateway + fallback origin. Remote config may override the
  /// primary via "apiBase" so the domain can change without a reinstall.
  static const String primaryBase = 'https://phoosar-api-mm.vercel.app';
  static const String fallbackBase =
      'https://phoosar-api.primren685.workers.dev';
  static String? remoteBaseOverride;

  static String get base =>
      (remoteBaseOverride != null && remoteBaseOverride!.isNotEmpty)
      ? remoteBaseOverride!
      : primaryBase;

  static Future<dynamic> _request(
    String method,
    String path, {
    Map<String, dynamic>? body,
    bool auth = true,
    Duration timeout = const Duration(seconds: 20),
  }) async {
    final headers = <String, String>{'Content-Type': 'application/json'};
    final token = Store.token;
    if (auth && token != null) headers['Authorization'] = 'Bearer $token';

    Future<http.Response> send(String baseUrl) {
      final uri = Uri.parse('$baseUrl$path');
      switch (method) {
        case 'POST':
          return http
              .post(uri, headers: headers, body: jsonEncode(body ?? {}))
              .timeout(timeout);
        case 'PUT':
          return http
              .put(uri, headers: headers, body: jsonEncode(body ?? {}))
              .timeout(timeout);
        case 'DELETE':
          return http.delete(uri, headers: headers).timeout(timeout);
        default:
          return http.get(uri, headers: headers).timeout(timeout);
      }
    }

    http.Response res;
    try {
      res = await send(base);
      // Gateway down / not deployed yet: retry once on the origin.
      if (res.statusCode >= 500 && base != fallbackBase) {
        res = await send(fallbackBase);
      }
    } catch (_) {
      if (base == fallbackBase) {
        throw ApiException('အင်တာနက် ချိတ်ဆက်မှု မရပါ၊ ပြန်စမ်းကြည့်ပါ', 0);
      }
      try {
        res = await send(fallbackBase);
      } catch (_) {
        throw ApiException('အင်တာနက် ချိတ်ဆက်မှု မရပါ၊ ပြန်စမ်းကြည့်ပါ', 0);
      }
    }
    dynamic decoded;
    try {
      decoded = jsonDecode(utf8.decode(res.bodyBytes));
    } catch (_) {
      decoded = null;
    }
    if (res.statusCode >= 200 && res.statusCode < 300) return decoded;
    final message = (decoded is Map && decoded['message'] is String)
        ? decoded['message'] as String
        : 'အမှားတစ်ခု ဖြစ်သွားပါတယ် (${res.statusCode})';
    throw ApiException(message, res.statusCode);
  }

  // --- Auth (bot deep-link code) ---
  static Future<({String code, String deepLink})> authStart() async {
    final j =
        await _request('POST', '/auth/code/start', auth: false)
            as Map<String, dynamic>;
    return (code: '${j['code']}', deepLink: '${j['deepLink']}');
  }

  /// Long-polls once (server holds up to 25s). Returns the token when the
  /// bot has confirmed, null while still pending.
  static Future<String?> authPoll(String code) async {
    final j =
        await _request(
              'GET',
              '/auth/code/poll?code=$code&wait=25',
              auth: false,
              timeout: const Duration(seconds: 35),
            )
            as Map<String, dynamic>;
    if (j['status'] == 'ok' && j['token'] is String)
      return j['token'] as String;
    return null;
  }

  // --- Main data ---
  static Future<Bootstrap> bootstrap() async {
    final j = await _request('GET', '/bootstrap') as Map<String, dynamic>;
    final meRaw = j['me'];
    final discover = <CardProfile>[];
    if (j['discover'] is List) {
      for (final c in j['discover'] as List) {
        if (c is Map<String, dynamic>) discover.add(CardProfile.fromJson(c));
      }
    }
    final matches = <MatchItem>[];
    if (j['matches'] is List) {
      for (final m in j['matches'] as List) {
        if (m is Map<String, dynamic> && m['partner'] is Map<String, dynamic>) {
          matches.add(
            MatchItem(
              '${m['id']}',
              CardProfile.fromJson(m['partner'] as Map<String, dynamic>),
            ),
          );
        }
      }
    }
    final likes = j['likesIncomingCount'];
    final queue = j['queue'];
    return Bootstrap(
      meRaw is Map<String, dynamic> ? MeProfile.fromJson(meRaw) : null,
      discover,
      likes is Map ? ((likes['count'] as num?)?.toInt() ?? 0) : 0,
      matches,
      queue is Map ? '${queue['status'] ?? 'idle'}' : 'idle',
    );
  }

  static Future<List<CardProfile>> discover() async {
    final j =
        await _request('GET', '/discover?limit=50') as Map<String, dynamic>;
    final out = <CardProfile>[];
    if (j['cards'] is List) {
      for (final c in j['cards'] as List) {
        if (c is Map<String, dynamic>) out.add(CardProfile.fromJson(c));
      }
    }
    return out;
  }

  /// Returns matched partner when this swipe created a mutual match.
  static Future<CardProfile?> swipe(int targetId, String action) async {
    final j =
        await _request(
              'POST',
              '/swipes/batch',
              body: {
                'swipes': [
                  {'targetId': targetId, 'action': action},
                ],
              },
            )
            as Map<String, dynamic>;
    final results = j['results'];
    if (results is List && results.isNotEmpty) {
      final r = results.first;
      if (r is Map<String, dynamic>) {
        if (r['error'] != null) {
          throw ApiException(
            'ဒီနေ့အတွက် အကန့်အသတ် ပြည့်သွားပြီ၊ မနက်ဖြန် ပြန်လာပါ',
            429,
          );
        }
        if (r['matched'] == true && r['match'] is Map<String, dynamic>) {
          final partner = (r['match'] as Map<String, dynamic>)['partner'];
          if (partner is Map<String, dynamic>)
            return CardProfile.fromJson(partner);
        }
      }
    }
    return null;
  }

  static Future<void> block(int targetId) =>
      _request('POST', '/block', body: {'targetId': targetId});
  static Future<void> report(int targetId, String reason) => _request(
    'POST',
    '/report',
    body: {'targetId': targetId, 'reason': reason},
  );

  // --- Anonymous queue chat ---
  static Future<String> queueJoin() async {
    final j =
        await _request('POST', '/queue/join', body: {}) as Map<String, dynamic>;
    return '${j['status'] ?? 'waiting'}';
  }

  static Future<String> queueStatus({bool wait = false}) async {
    final j =
        await _request(
              'GET',
              '/queue/status${wait ? '?wait=25' : ''}',
              timeout: const Duration(seconds: 35),
            )
            as Map<String, dynamic>;
    return '${j['status'] ?? 'idle'}';
  }

  static Future<void> queueLeave() =>
      _request('POST', '/queue/leave', body: {});
  static Future<void> chatEnd() => _request('POST', '/chat/end', body: {});

  static Future<List<ChatMessage>> chatMessages(
    double after, {
    bool wait = false,
  }) async {
    final j =
        await _request(
              'GET',
              '/chat/messages?after=$after${wait ? '&wait=25' : ''}',
              timeout: const Duration(seconds: 35),
            )
            as Map<String, dynamic>;
    final out = <ChatMessage>[];
    if (j['messages'] is List) {
      for (final m in j['messages'] as List) {
        if (m is Map<String, dynamic>) {
          out.add(
            ChatMessage(
              '${m['id']}',
              m['mine'] == true,
              '${m['text'] ?? ''}',
              (m['createdAt'] as num?)?.toDouble() ?? 0,
            ),
          );
        }
      }
    }
    return out;
  }

  static Future<ChatMessage> chatSend(String text) async {
    final j =
        await _request('POST', '/chat/messages', body: {'text': text})
            as Map<String, dynamic>;
    final m = j['message'] as Map<String, dynamic>;
    return ChatMessage(
      '${m['id']}',
      true,
      '${m['text'] ?? text}',
      (m['createdAt'] as num?)?.toDouble() ?? 0,
    );
  }

  // --- Own profile ---
  static Future<MeProfile> me() async {
    final j = await _request('GET', '/me') as Map<String, dynamic>;
    final raw = j['user'] is Map<String, dynamic>
        ? j['user'] as Map<String, dynamic>
        : (j['me'] is Map<String, dynamic>
              ? j['me'] as Map<String, dynamic>
              : j);
    return MeProfile.fromJson(raw);
  }

  static Future<void> saveProfile(Map<String, dynamic> fields) =>
      _request('PUT', '/me/profile', body: fields);

  static Future<void> deleteMe() => _request('DELETE', '/me');

  /// POST /me/photo {mime, data(base64)} — same as webapp profile photo.
  static Future<MeProfile> uploadPhoto(String mime, String base64Data) async {
    final j =
        await _request(
              'POST',
              '/me/photo',
              body: {'mime': mime, 'data': base64Data},
              timeout: const Duration(seconds: 60),
            )
            as Map<String, dynamic>;
    final raw = j['user'] is Map<String, dynamic>
        ? j['user'] as Map<String, dynamic>
        : j;
    return MeProfile.fromJson(raw);
  }

  static Future<MeProfile> deletePhoto() async {
    final j = await _request('DELETE', '/me/photo') as Map<String, dynamic>;
    final raw = j['user'] is Map<String, dynamic>
        ? j['user'] as Map<String, dynamic>
        : j;
    return MeProfile.fromJson(raw);
  }
}
