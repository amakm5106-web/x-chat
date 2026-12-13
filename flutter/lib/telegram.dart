import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:tdlib/td_raw.dart';

import 'config.dart';
import 'store.dart';

/// Real Telegram client backed by TDLib (official Telegram Database Library,
/// libtdjson native library bundled per-ABI by the `tdlib` package's build
/// hook). This is a genuine MTProto client: phone/code/2FA login, chat list,
/// history, realtime updates, sending and contacts all go through TDLib.
///
/// Credentials are injected at build time only:
///   flutter build apk \
///     --dart-define=TG_API_ID=<id> --dart-define=TG_API_HASH=<hash>
/// They are never stored in source. Note honestly: like the web bundle, the
/// built APK contains them and anyone who extracts the APK can read them.
const int tgApiId = int.fromEnvironment('TG_API_ID');
const String tgApiHash = String.fromEnvironment('TG_API_HASH');

bool get tgCredentialsPresent => tgApiId != 0 && tgApiHash.isNotEmpty;

enum TgAuthState {
  idle,
  starting,
  missingCredentials,
  waitPhone,
  waitCode,
  waitPassword,
  waitRegistration,
  waitOtherDevice,
  ready,
  loggingOut,
  closed,
  error,
}

class TgException implements Exception {
  final int code;
  final String message;
  const TgException(this.code, this.message);

  /// Burmese, user-facing explanation for the common TDLib/Telegram errors.
  String get burmese {
    final m = message.toUpperCase();
    if (m.contains('PHONE_NUMBER_INVALID'))
      return 'ဖုန်းနံပါတ် မမှန်ပါ။ နိုင်ငံကုဒ် (+95) အပါအဝင် ပြန်ရိုက်ပါ။';
    if (m.contains('PHONE_NUMBER_BANNED'))
      return 'ဒီဖုန်းနံပါတ်ကို Telegram က ပိတ်ထားပါတယ်။';
    if (m.contains('PHONE_CODE_INVALID'))
      return 'ကုဒ် မှားနေပါတယ်။ ပြန်စစ်ပြီး ရိုက်ပါ။';
    if (m.contains('PHONE_CODE_EXPIRED'))
      return 'ကုဒ် သက်တမ်းကုန်သွားပါပြီ။ ကုဒ်အသစ် တောင်းပါ။';
    if (m.contains('PASSWORD_HASH_INVALID'))
      return 'Two-step verification စကားဝှက် မှားနေပါတယ်။';
    if (m.contains('API_ID_INVALID') || m.contains('API_ID_PUBLISHED_FLOOD')) {
      return 'App ရဲ့ api_id/api_hash မမှန်ပါ။ Build လုပ်သူကို အကြောင်းကြားပါ။';
    }
    if (m.startsWith('FLOOD_WAIT')) {
      final secs = RegExp(r'(\d+)').firstMatch(m)?.group(1);
      return 'ခဏ စောင့်ရပါမယ်${secs != null ? ' ($secs စက္ကန့်)' : ''}။ ပြီးမှ ထပ်စမ်းပါ။';
    }
    if (m.contains('CHAT_TITLE_EMPTY')) return 'နာမည် ထည့်ပါ။';
    if (m.contains('USER_NOT_FOUND') || m.contains('PHONE_NOT_OCCUPIED'))
      return 'ဒီဖုန်းနံပါတ်နဲ့ Telegram account မတွေ့ပါ။';
    if (m.contains('USER_PRIVACY_RESTRICTED'))
      return 'ဒီလူရဲ့ privacy ဆက်တင်ကြောင့် ထည့်လို့ မရပါ။';
    if (m.contains('CHANNELS_TOO_MUCH') ||
        m.contains('CHANNELS_ADMIN_PUBLIC_TOO_MUCH'))
      return 'ချန်နယ်/အုပ်စု အရေအတွက် ကန့်သတ်ချက် ပြည့်နေပါပြီ။';
    if (m.contains('NETWORK') || code == 0)
      return 'အင်တာနက် ချိတ်ဆက်မှု မရပါ။ ပြန်စမ်းပါ။';
    return 'အမှားဖြစ်သွားပါတယ်: $message';
  }

  @override
  String toString() => 'TgException($code, $message)';
}

typedef TgJson = Map<String, dynamic>;

TgJson? _map(Object? v) => v is Map ? v.cast<String, dynamic>() : null;
int _int(Object? v) => v is int ? v : int.tryParse('${v ?? ''}') ?? 0;
String _str(Object? v) => v is String ? v : '';

class TgChat {
  final int id;
  String title;
  String type; // chatTypePrivate / BasicGroup / Supergroup / Secret
  int unreadCount;
  bool isPinned;
  int order;
  TgMessage? lastMessage;
  String? photoPath; // downloaded small photo, if any
  Uint8List? miniThumb;
  int? photoFileId;
  bool isChannel;
  bool isVerified;
  bool isMuted = false;
  bool isArchived = false;
  int archiveOrder = 0;
  final Set<int> folderIds = {};
  int lastReadOutboxMessageId = 0;
  String draftText = '';

  TgChat({
    required this.id,
    required this.title,
    required this.type,
    this.unreadCount = 0,
    this.isPinned = false,
    this.order = 0,
    this.lastMessage,
    this.photoPath,
    this.miniThumb,
    this.photoFileId,
    this.isChannel = false,
    this.isVerified = false,
  });

  bool get isPrivate => type == 'chatTypePrivate';
  bool get isGroup =>
      type == 'chatTypeBasicGroup' ||
      (type == 'chatTypeSupergroup' && !isChannel);

  factory TgChat.fromJson(TgJson j) {
    final typeJson = _map(j['type']);
    final photo = _map(j['photo']);
    final small = _map(photo?['small']);
    final local = _map(small?['local']);
    final mini = _map(photo?['minithumbnail']);
    var order = 0;
    var pinned = false;
    var archived = false;
    var archiveOrder = 0;
    final folderIds = <int>{};
    final positions = j['positions'];
    if (positions is List) {
      for (final p in positions) {
        final pm = _map(p);
        final list = _map(pm?['list']);
        switch (list?['@type']) {
          case 'chatListMain':
            order = _int(pm?['order']);
            pinned = pm?['is_pinned'] == true;
          case 'chatListArchive':
            archived = _int(pm?['order']) != 0;
            archiveOrder = _int(pm?['order']);
          case 'chatListFolder':
            if (_int(pm?['order']) != 0) {
              folderIds.add(_int(list?['chat_folder_id']));
            }
        }
      }
    }
    final notif = _map(j['notification_settings']);
    final chat = TgChat(
      id: _int(j['id']),
      title: _str(j['title']),
      type: _str(typeJson?['@type']),
      unreadCount: _int(j['unread_count']),
      isPinned: pinned,
      order: order,
      lastMessage: _map(j['last_message']) == null
          ? null
          : TgMessage.fromJson(_map(j['last_message'])!),
      photoPath:
          (_str(local?['path']).isNotEmpty &&
              local?['is_downloading_completed'] == true)
          ? _str(local?['path'])
          : null,
      miniThumb: _decodeMini(_str(mini?['data'])),
      photoFileId: small == null ? null : _int(small['id']),
      isChannel: typeJson?['is_channel'] == true,
    );
    chat.isMuted =
        notif?['use_default_mute_for'] == false &&
        _int(notif?['mute_for']) > 0;
    chat.isArchived = archived;
    chat.archiveOrder = archiveOrder;
    chat.folderIds.addAll(folderIds);
    chat.lastReadOutboxMessageId = _int(j['last_read_outbox_message_id']);
    final draft = _map(j['draft_message']);
    final draftContent = _map(draft?['input_message_text']);
    chat.draftText = _str(_map(draftContent?['text'])?['text']);
    return chat;
  }
}

Uint8List? _decodeMini(String b64) {
  if (b64.isEmpty) return null;
  try {
    return base64Decode(b64);
  } catch (_) {
    return null;
  }
}

class TgUser {
  final int id;
  String firstName;
  String lastName;
  String username;
  String phoneNumber;
  String statusType;
  String? photoPath;
  Uint8List? miniThumb;
  int? photoFileId;
  bool isContact;
  bool isVerified;
  bool isPremium;

  TgUser({
    required this.id,
    this.firstName = '',
    this.lastName = '',
    this.username = '',
    this.phoneNumber = '',
    this.statusType = '',
    this.photoPath,
    this.miniThumb,
    this.photoFileId,
    this.isContact = false,
    this.isVerified = false,
    this.isPremium = false,
  });

  String get displayName {
    final n = '$firstName $lastName'.trim();
    return n.isNotEmpty
        ? n
        : (username.isNotEmpty ? '@$username' : 'အသုံးပြုသူ');
  }

  bool get isOnline => statusType == 'userStatusOnline';

  factory TgUser.fromJson(TgJson j) {
    final usernames = _map(j['usernames']);
    final active = usernames?['active_usernames'];
    final photo = _map(j['profile_photo']);
    final small = _map(photo?['small']);
    final local = _map(small?['local']);
    final mini = _map(photo?['minithumbnail']);
    return TgUser(
      id: _int(j['id']),
      firstName: _str(j['first_name']),
      lastName: _str(j['last_name']),
      username: active is List && active.isNotEmpty ? _str(active.first) : '',
      phoneNumber: _str(j['phone_number']),
      statusType: _str(_map(j['status'])?['@type']),
      photoPath:
          (_str(local?['path']).isNotEmpty &&
              local?['is_downloading_completed'] == true)
          ? _str(local?['path'])
          : null,
      miniThumb: _decodeMini(_str(mini?['data'])),
      photoFileId: small == null ? null : _int(small['id']),
      isContact: j['is_contact'] == true,
      isVerified: j['is_verified'] == true,
      isPremium: j['is_premium'] == true,
    );
  }
}

/// Telegram service account (login codes etc.). Its message text must
/// NEVER appear in chat-list previews, search results or notifications —
/// a screenshot of the chat list leaked a login code. Inside the chat
/// itself the user still sees the real text (they need the code).
const int tgServiceUserId = 777000;
const String tgServiceMaskedPreview = 'လုံခြုံရေး မက်ဆေ့ချ် •••';

bool isServiceChatId(int chatId) => chatId == tgServiceUserId;

class TgReaction {
  final String emoji;
  final int count;
  final bool chosen;
  const TgReaction(this.emoji, this.count, this.chosen);
}

class TgMessage {
  final int id;
  final int chatId;
  final int senderUserId; // 0 when sender is a chat/channel
  final bool isOutgoing;
  final int date; // unix seconds
  String text;
  String mediaLabel; // e.g. [ဓာတ်ပုံ] when no text
  int? photoFileId;
  String? photoPath;
  Uint8List? miniThumb;
  bool sending;
  bool sendFailed;
  // Media payload (voice/audio/document/video/sticker/animation).
  String mediaKind = ''; // voice|audio|document|video|sticker|animation|''
  int? mediaFileId;
  String? mediaPath;
  int mediaDuration = 0; // seconds
  String mediaFileName = '';
  int mediaSize = 0;
  bool isChannelPost = false;
  int editDate = 0;
  int replyToMessageId = 0;
  List<TgReaction> reactions = const [];
  // Poll payload
  String pollQuestion = '';
  List<({String text, int voters, int percent, bool chosen})> pollOptions =
      const [];
  int pollTotalVoters = 0;
  bool pollClosed = false;
  double latitude = 0;
  List<({int offset, int length, String type, String customEmojiId})> entities = const [];
  List<List<({String text, String kind, String data})>> inlineKeyboard =
      const [];
  double longitude = 0;
  int viewCount = 0;
  int replyCount = 0;

  TgMessage({
    required this.id,
    required this.chatId,
    required this.senderUserId,
    required this.isOutgoing,
    required this.date,
    this.text = '',
    this.mediaLabel = '',
    this.photoFileId,
    this.photoPath,
    this.miniThumb,
    this.sending = false,
    this.sendFailed = false,
  });

  bool get isService => isServiceChatId(chatId) || senderUserId == tgServiceUserId;

  /// Safe one-line preview for lists/search/notifications. Service-chat
  /// text (login codes) is always masked.
  String get preview {
    if (isService) return tgServiceMaskedPreview;
    return text.isNotEmpty ? text : mediaLabel;
  }

  /// Text shown inside the open chat (real text, even for service chat).
  String get bubbleText => text.isNotEmpty ? text : mediaLabel;
  DateTime get dateTime => DateTime.fromMillisecondsSinceEpoch(date * 1000);

  factory TgMessage.fromJson(TgJson j) {
    final sender = _map(j['sender_id']);
    final content = _map(j['content']) ?? const {};
    final parsed = parseContent(content);
    final sendingState = _map(j['sending_state']);
    final msg = TgMessage(
      id: _int(j['id']),
      chatId: _int(j['chat_id']),
      senderUserId: sender?['@type'] == 'messageSenderUser'
          ? _int(sender?['user_id'])
          : 0,
      isOutgoing: j['is_outgoing'] == true,
      date: _int(j['date']),
      text: parsed.$1,
      mediaLabel: parsed.$2,
      photoFileId: parsed.$3,
      photoPath: parsed.$4,
      miniThumb: parsed.$5,
      sending: sendingState?['@type'] == 'messageSendingStatePending',
      sendFailed: sendingState?['@type'] == 'messageSendingStateFailed',
    );
    msg.isChannelPost = j['is_channel_post'] == true;
    msg.editDate = _int(j['edit_date']);
    final replyTo = _map(j['reply_to']);
    if (replyTo?['@type'] == 'messageReplyToMessage') {
      msg.replyToMessageId = _int(replyTo?['message_id']);
    }
    fillInteraction(msg, _map(j['interaction_info']));
    final textObj = _map(_map(j['content'])?['text']);
    final ents = textObj?['entities'];
    if (ents is List) {
      msg.entities = ents
          .map(_map)
          .whereType<TgJson>()
          .map(
            (e) => (
              offset: _int(e['offset']),
              length: _int(e['length']),
              type: _str(_map(e['type'])?['@type']),
              customEmojiId: '${_map(e['type'])?['custom_emoji_id'] ?? ''}',
            ),
          )
          .toList();
    }
    final markup = _map(j['reply_markup']);
    if (markup?['@type'] == 'replyMarkupInlineKeyboard') {
      final rows = markup?['rows'];
      if (rows is List) {
        msg.inlineKeyboard = rows
            .whereType<List>()
            .map(
              (row) => row
                  .map(_map)
                  .whereType<TgJson>()
                  .map((b) {
                    final type = _map(b['type']);
                    return (
                      text: _str(b['text']),
                      kind: _str(type?['@type']),
                      data: _str(type?['url']).isNotEmpty
                          ? _str(type?['url'])
                          : _str(type?['data']),
                    );
                  })
                  .toList(),
            )
            .toList();
      }
    }
    fillMedia(msg, content);
    return msg;
  }

  static void fillInteraction(TgMessage msg, TgJson? info) {
    if (info == null) return;
    msg.viewCount = _int(info['view_count']);
    msg.replyCount = _int(_map(info['reply_info'])?['reply_count']);
    final reactions = _map(info['reactions']);
    final list = reactions?['reactions'];
    if (list is List) {
      msg.reactions = list
          .map(_map)
          .whereType<TgJson>()
          .map((r) {
            final type = _map(r['type']);
            final emoji = type?['@type'] == 'reactionTypeEmoji'
                ? _str(type?['emoji'])
                : '';
            return TgReaction(
              emoji,
              _int(r['total_count']),
              r['is_chosen'] == true,
            );
          })
          .where((r) => r.emoji.isNotEmpty)
          .toList();
    }
  }

  /// Extract downloadable media file info for voice/audio/doc/video/etc.
  static void fillMedia(TgMessage msg, TgJson c) {
    void fileOf(TgJson? f) {
      if (f == null) return;
      msg.mediaFileId = _int(f['id']);
      msg.mediaSize = _int(f['size']);
      final local = _map(f['local']);
      if (_str(local?['path']).isNotEmpty &&
          local?['is_downloading_completed'] == true) {
        msg.mediaPath = _str(local?['path']);
      }
    }

    switch (_str(c['@type'])) {
      case 'messageVoiceNote':
        final v = _map(c['voice_note']);
        msg.mediaKind = 'voice';
        msg.mediaDuration = _int(v?['duration']);
        fileOf(_map(v?['voice']));
      case 'messageAudio':
        final a = _map(c['audio']);
        msg.mediaKind = 'audio';
        msg.mediaDuration = _int(a?['duration']);
        msg.mediaFileName = _str(a?['file_name']);
        fileOf(_map(a?['audio']));
      case 'messageDocument':
        final d = _map(c['document']);
        msg.mediaKind = 'document';
        msg.mediaFileName = _str(d?['file_name']);
        fileOf(_map(d?['document']));
      case 'messageVideo':
        final v = _map(c['video']);
        msg.mediaKind = 'video';
        msg.mediaDuration = _int(v?['duration']);
        msg.mediaFileName = _str(v?['file_name']);
        fileOf(_map(v?['video']));
        msg.miniThumb ??= _decodeMini(
          _str(_map(v?['minithumbnail'])?['data']),
        );
      case 'messageAnimation':
        final a = _map(c['animation']);
        msg.mediaKind = 'animation';
        msg.mediaDuration = _int(a?['duration']);
        fileOf(_map(a?['animation']));
        msg.miniThumb ??= _decodeMini(
          _str(_map(a?['minithumbnail'])?['data']),
        );
      case 'messageSticker':
        final s = _map(c['sticker']);
        msg.mediaKind = 'sticker';
        fileOf(_map(s?['sticker']));
      case 'messageLocation':
        final loc = _map(c['location']);
        msg.mediaKind = 'location';
        msg.latitude = (loc?['latitude'] as num?)?.toDouble() ?? 0;
        msg.longitude = (loc?['longitude'] as num?)?.toDouble() ?? 0;
      case 'messagePoll':
        final poll = _map(c['poll']);
        msg.mediaKind = 'poll';
        msg.pollQuestion = _str(_map(poll?['question'])?['text']);
        msg.pollTotalVoters = _int(poll?['total_voter_count']);
        msg.pollClosed = poll?['is_closed'] == true;
        final opts = poll?['options'];
        if (opts is List) {
          msg.pollOptions = opts
              .map(_map)
              .whereType<TgJson>()
              .map(
                (o) => (
                  text: _str(_map(o['text'])?['text']),
                  voters: _int(o['voter_count']),
                  percent: _int(o['vote_percentage']),
                  chosen: o['is_chosen'] == true,
                ),
              )
              .toList();
        }
    }
  }

  /// Returns (text, mediaLabel, photoFileId, photoPath, miniThumb).
  static (String, String, int?, String?, Uint8List?) parseContent(TgJson c) {
    String caption() => _str(_map(c['caption'])?['text']);
    switch (_str(c['@type'])) {
      case 'messageText':
        return (_str(_map(c['text'])?['text']), '', null, null, null);
      case 'messagePhoto':
        final photo = _map(c['photo']);
        final sizes = photo?['sizes'];
        TgJson? best;
        if (sizes is List && sizes.isNotEmpty) {
          // Prefer a medium size (type 'm'/'x') over the largest original.
          for (final s in sizes) {
            final sm = _map(s);
            if (sm != null && (sm['type'] == 'm' || sm['type'] == 'x'))
              best = sm;
          }
          best ??= _map(sizes.last);
        }
        final file = _map(best?['photo']);
        final local = _map(file?['local']);
        final mini = _map(photo?['minithumbnail']);
        return (
          caption(),
          '[ဓာတ်ပုံ]',
          file == null ? null : _int(file['id']),
          (_str(local?['path']).isNotEmpty &&
                  local?['is_downloading_completed'] == true)
              ? _str(local?['path'])
              : null,
          _decodeMini(_str(mini?['data'])),
        );
      case 'messageVideo':
        return (caption(), '[ဗီဒီယို]', null, null, null);
      case 'messageAnimation':
        return (caption(), '[GIF]', null, null, null);
      case 'messageDocument':
        final name = _str(_map(c['document'])?['file_name']);
        return (
          caption(),
          name.isNotEmpty ? '[ဖိုင်] $name' : '[ဖိုင်]',
          null,
          null,
          null,
        );
      case 'messageAudio':
        final title = _str(_map(c['audio'])?['title']);
        return (
          caption(),
          title.isNotEmpty ? '[သီချင်း] $title' : '[အသံဖိုင်]',
          null,
          null,
          null,
        );
      case 'messageVoiceNote':
        return (caption(), '[အသံမှတ်စု]', null, null, null);
      case 'messageVideoNote':
        return ('', '[ဗီဒီယို မှတ်စု]', null, null, null);
      case 'messageSticker':
        final emoji = _str(_map(c['sticker'])?['emoji']);
        return ('', emoji.isNotEmpty ? emoji : '[စတစ်ကာ]', null, null, null);
      case 'messageLocation':
        return ('', '[တည်နေရာ]', null, null, null);
      case 'messageVenue':
        return (
          '',
          '[နေရာ] ${_str(_map(c['venue'])?['title'])}',
          null,
          null,
          null,
        );
      case 'messageContact':
        final contact = _map(c['contact']);
        return (
          '',
          '[အဆက်အသွယ်] ${_str(contact?['first_name'])}',
          null,
          null,
          null,
        );
      case 'messagePoll':
        return (
          '',
          '[စစ်တမ်း] ${_str(_map(_map(c['poll'])?['question'])?['text'])}',
          null,
          null,
          null,
        );
      case 'messageDice':
        return ('', _str(c['emoji']), null, null, null);
      case 'messageCall':
        return ('', '[ဖုန်းခေါ်ဆိုမှု]', null, null, null);
      case 'messageChatAddMembers':
        return ('', 'အဖွဲ့ဝင် အသစ် ထည့်လိုက်ပါတယ်', null, null, null);
      case 'messageChatJoinByLink':
      case 'messageChatJoinByRequest':
        return ('', 'အဖွဲ့ထဲ ဝင်လာပါတယ်', null, null, null);
      case 'messageChatDeleteMember':
        return ('', 'အဖွဲ့ဝင် ထွက်သွားပါတယ်', null, null, null);
      case 'messageChatChangeTitle':
        return (
          '',
          'အဖွဲ့နာမည် ပြောင်းလိုက်ပါတယ်: ${_str(c['title'])}',
          null,
          null,
          null,
        );
      case 'messageChatChangePhoto':
        return ('', 'အဖွဲ့ပုံ ပြောင်းလိုက်ပါတယ်', null, null, null);
      case 'messagePinMessage':
        return ('', 'စာတစ်စောင် pin လုပ်ထားပါတယ်', null, null, null);
      case 'messageChatSetTheme':
      case 'messageChatSetBackground':
        return ('', 'နောက်ခံ ပြောင်းလိုက်ပါတယ်', null, null, null);
      case 'messageExpiredPhoto':
      case 'messageExpiredVideo':
        return ('', '[သက်တမ်းကုန်သွားသော မီဒီယာ]', null, null, null);
      default:
        final t = caption();
        return (t, t.isEmpty ? '[စာ]' : '', null, null, null);
    }
  }
}

/// One post in the News feed: a message plus the channel it came from.
class TgFeedItem {
  final TgChat channel;
  final TgMessage message;
  const TgFeedItem({required this.channel, required this.message});
}

class TgFolder {
  final int id;
  final String title;
  const TgFolder(this.id, this.title);
}

class TgStory {
  final int id;
  final int posterChatId;
  final int date;
  final bool isVideo;
  final int? photoFileId;
  String? photoPath;
  final Uint8List? miniThumb;
  final String caption;
  TgStory({
    required this.id,
    required this.posterChatId,
    required this.date,
    this.isVideo = false,
    this.photoFileId,
    this.photoPath,
    this.miniThumb,
    this.caption = '',
  });
}

class TgStoryPoster {
  final int chatId;
  final int total;
  final int unread;
  const TgStoryPoster(this.chatId, this.total, this.unread);
}

class TelegramService extends ChangeNotifier {
  /// Local account slot id; each account gets its own TDLib database dir.
  final String accountId;
  TelegramService({this.accountId = 'main'});
  static const _storageChannel = MethodChannel('xchat/storage');

  Tdlib? _tdlib;
  TdClient? _client;
  StreamSubscription<TgJson>? _updatesSub;
  bool _starting = false;

  TgAuthState authState = TgAuthState.idle;
  String? errorMessage;
  String connectionState = '';

  // Auth flow details from TDLib.
  String codePhoneNumber = '';
  String codeType = '';
  int codeLength = 5;
  int codeTimeout = 0;
  String passwordHint = '';
  String otherDeviceLink = '';

  TgUser? me;
  List<TgFolder> folders = const [];
  List<TgStoryPoster> storyPosters = const [];
  int? xsiteChatId; // resolved @xsitemm channel (never a group)
  bool _xsiteResolving = false;
  TgChat? get xsiteChat => xsiteChatId == null ? null : _chats[xsiteChatId];
  final Map<int, String> typingByChat = {}; // chatId -> action type
  final Map<int, TgChat> _chats = {};
  final Map<int, TgUser> _users = {};
  List<int> _contactIds = [];
  bool chatsLoading = false;
  bool contactsLoading = false;
  final Set<int> _photoDownloading = {};
  final Set<int> _photoFailed = {};
  int _photoActive = 0;

  /// Fired for every genuinely new message (realtime), so an open chat
  /// screen can append it. Also fired for content edits/deletes via
  /// [messageEvents] with the raw update.
  final StreamController<TgMessage> _newMessages =
      StreamController<TgMessage>.broadcast();
  final StreamController<TgJson> _messageEvents =
      StreamController<TgJson>.broadcast();
  Stream<TgMessage> get newMessages => _newMessages.stream;
  Stream<TgJson> get messageEvents => _messageEvents.stream;

  bool get isReady => authState == TgAuthState.ready;

  List<TgChat> get chats {
    final list =
        _chats.values.where((c) => c.order != 0 && !c.isArchived).toList()
          ..sort((a, b) => b.order.compareTo(a.order));
    return list;
  }

  List<TgChat> get archivedChats {
    final list = _chats.values.where((c) => c.isArchived).toList()
      ..sort((a, b) => b.archiveOrder.compareTo(a.archiveOrder));
    return list;
  }

  List<TgUser> get contacts {
    final list =
        _contactIds.map((id) => _users[id]).whereType<TgUser>().toList()
          ..sort((a, b) => a.displayName.compareTo(b.displayName));
    return list;
  }

  TgChat? chatById(int id) => _chats[id];
  TgUser? userById(int id) => _users[id];

  /// Avatars: TDLib only gives a blurred minithumbnail until the small
  /// photo file is explicitly downloaded. Queue downloads (max 6 at a
  /// time, deduped) for every chat/user we learn about; updateFile and
  /// the download result fill photoPath and repaint.
  void ensureChatPhoto(TgChat chat) =>
      _ensurePhoto(chat.photoFileId, chat.photoPath);
  void ensureUserPhoto(TgUser user) =>
      _ensurePhoto(user.photoFileId, user.photoPath);

  void _ensurePhoto(int? fileId, String? path) {
    if (fileId == null || fileId == 0) return;
    if (path != null && path.isNotEmpty) return;
    if (_photoDownloading.contains(fileId) || _photoFailed.contains(fileId)) {
      return;
    }
    if (_photoActive >= 6) {
      // Retry shortly; chat list order means visible rows queued first.
      Future<void>.delayed(const Duration(seconds: 2), () {
        for (final c in _chats.values) {
          if (c.photoFileId == fileId) ensureChatPhoto(c);
        }
        for (final u in _users.values) {
          if (u.photoFileId == fileId) ensureUserPhoto(u);
        }
      });
      return;
    }
    _photoDownloading.add(fileId);
    _photoActive++;
    unawaited(() async {
      try {
        final downloaded = await downloadFile(fileId, priority: 24);
        if (downloaded != null && downloaded.isNotEmpty) {
          for (final c in _chats.values) {
            if (c.photoFileId == fileId) c.photoPath = downloaded;
          }
          for (final u in _users.values) {
            if (u.photoFileId == fileId) u.photoPath = downloaded;
          }
          if (me?.photoFileId == fileId) me!.photoPath = downloaded;
          notifyListeners();
        } else {
          _photoFailed.add(fileId);
        }
      } catch (_) {
        _photoFailed.add(fileId);
      } finally {
        _photoDownloading.remove(fileId);
        _photoActive--;
      }
    }());
  }

  final Map<String, String> _customEmojiPaths = {};
  final Set<String> _customEmojiLoading = {};
  String? customEmojiPath(String id) => _customEmojiPaths[id];

  /// Premium/custom emoji: fetch sticker thumbnails via TDLib and
  /// download them so messages render the real emoji inline instead
  /// of a placeholder. Animated (tgs) emoji use their static
  /// thumbnail; webp emoji render directly.
  Future<String?> ensureCustomEmoji(String id) async {
    if (id.isEmpty || id == '0') return null;
    final cached = _customEmojiPaths[id];
    if (cached != null) return cached;
    if (_customEmojiLoading.contains(id)) return null;
    _customEmojiLoading.add(id);
    try {
      final res = await _invoke({
        '@type': 'getCustomEmojiStickers',
        'custom_emoji_ids': [int.tryParse(id) ?? id],
      });
      final stickers = res['stickers'];
      if (stickers is List && stickers.isNotEmpty) {
        final st = _map(stickers.first);
        final thumbFile = _map(_map(st?['thumbnail'])?['file']);
        final stickerFile = _map(st?['sticker']);
        final format = _str(_map(st?['format'])?['@type']);
        // Prefer thumbnail (always raster); fall back to sticker file
        // for webp. tgs/webm sticker files are not raster images.
        final file = thumbFile ??
            (format.contains('Webp') ? stickerFile : null);
        final fileId = file == null ? 0 : _int(file['id']);
        final local = _map(file?['local']);
        String? path =
            (_str(local?['path']).isNotEmpty &&
                local?['is_downloading_completed'] == true)
            ? _str(local?['path'])
            : null;
        path ??= fileId == 0 ? null : await downloadFile(fileId, priority: 20);
        if (path != null && path.isNotEmpty) {
          _customEmojiPaths[id] = path;
          notifyListeners();
          return path;
        }
      }
    } catch (_) {
      // Fallback emoji text remains visible.
    } finally {
      _customEmojiLoading.remove(id);
    }
    return null;
  }

  void _ensureAllPhotos() {
    for (final c in chats) {
      ensureChatPhoto(c);
    }
    for (final c in archivedChats) {
      ensureChatPhoto(c);
    }
    if (me != null) ensureUserPhoto(me!);
    for (final u in contacts) {
      ensureUserPhoto(u);
    }
  }

  Future<void> start() async {
    if (_starting || _client != null) return;
    if (!tgCredentialsPresent) {
      authState = TgAuthState.missingCredentials;
      notifyListeners();
      return;
    }
    _starting = true;
    authState = TgAuthState.starting;
    notifyListeners();
    try {
      _tdlib = await Tdlib.start();
      _client = _tdlib!.createClient();
      _updatesSub = _client!.raw.updates.listen(
        _onUpdate,
        onError: (Object e) {
          errorMessage = '$e';
          notifyListeners();
        },
      );
      // If TDLib already reported a state before we subscribed, replay it.
      final current = _client!.raw.authorizationState;
      if (current != null) {
        await _onAuthorizationState(current);
      }
    } catch (e) {
      authState = TgAuthState.error;
      errorMessage = 'Telegram client စတင်လို့ မရပါ: $e';
      notifyListeners();
    } finally {
      _starting = false;
    }
  }

  Future<TgJson> _invoke(TgJson request) async {
    final client = _client;
    if (client == null) throw const TgException(0, 'CLIENT_NOT_STARTED');
    final res = await client.raw.invoke(request);
    if (res['@type'] == 'error') {
      throw TgException(_int(res['code']), _str(res['message']));
    }
    return res;
  }

  void _onUpdate(TgJson u) {
    switch (_str(u['@type'])) {
      case 'updateAuthorizationState':
        final state = _map(u['authorization_state']);
        if (state != null) unawaited(_onAuthorizationState(state));
      case 'updateConnectionState':
        connectionState = _str(_map(u['state'])?['@type']);
        notifyListeners();
      case 'updateNewChat':
        final chat = _map(u['chat']);
        if (chat != null) {
          final parsed = TgChat.fromJson(chat);
          final old = _chats[parsed.id];
          if (parsed.photoPath == null &&
              old != null &&
              old.photoFileId == parsed.photoFileId) {
            parsed.photoPath = old.photoPath;
          }
          _chats[parsed.id] = parsed;
          ensureChatPhoto(parsed);
          notifyListeners();
        }
      case 'updateChatLastMessage':
        final chat = _chats[_int(u['chat_id'])];
        if (chat != null) {
          final lm = _map(u['last_message']);
          chat.lastMessage = lm == null ? null : TgMessage.fromJson(lm);
          final positions = u['positions'];
          if (positions is List) {
            for (final p in positions) {
              final pm = _map(p);
              if (_map(pm?['list'])?['@type'] == 'chatListMain') {
                chat.order = _int(pm?['order']);
                chat.isPinned = pm?['is_pinned'] == true;
              }
            }
          }
          notifyListeners();
        }
      case 'updateChatPosition':
        final chat = _chats[_int(u['chat_id'])];
        final pos = _map(u['position']);
        final list = _map(pos?['list']);
        if (chat != null) {
          switch (list?['@type']) {
            case 'chatListMain':
              chat.order = _int(pos?['order']);
              chat.isPinned = pos?['is_pinned'] == true;
            case 'chatListArchive':
              chat.archiveOrder = _int(pos?['order']);
              chat.isArchived = chat.archiveOrder != 0;
            case 'chatListFolder':
              final fid = _int(list?['chat_folder_id']);
              if (_int(pos?['order']) != 0) {
                chat.folderIds.add(fid);
              } else {
                chat.folderIds.remove(fid);
              }
          }
          notifyListeners();
        }
      case 'updateChatReadInbox':
        final chat = _chats[_int(u['chat_id'])];
        if (chat != null) {
          chat.unreadCount = _int(u['unread_count']);
          notifyListeners();
        }
      case 'updateChatTitle':
        final chat = _chats[_int(u['chat_id'])];
        if (chat != null) {
          chat.title = _str(u['title']);
          notifyListeners();
        }
      case 'updateChatPhoto':
        final chat = _chats[_int(u['chat_id'])];
        if (chat != null) {
          final photo = _map(u['photo']);
          final small = _map(photo?['small']);
          final local = _map(small?['local']);
          chat.photoFileId = small == null ? null : _int(small['id']);
          chat.photoPath =
              (_str(local?['path']).isNotEmpty &&
                  local?['is_downloading_completed'] == true)
              ? _str(local?['path'])
              : null;
          chat.miniThumb = _decodeMini(
            _str(_map(photo?['minithumbnail'])?['data']),
          );
          _photoFailed.remove(chat.photoFileId);
          ensureChatPhoto(chat);
          notifyListeners();
        }
      case 'updateNewMessage':
        final m = _map(u['message']);
        if (m != null) {
          final msg = TgMessage.fromJson(m);
          final chat = _chats[msg.chatId];
          if (chat != null &&
              (chat.lastMessage == null || msg.id >= chat.lastMessage!.id)) {
            chat.lastMessage = msg;
          }
          _newMessages.add(msg);
          notifyListeners();
        }
      case 'updateMessageContent':
      case 'updateDeleteMessages':
      case 'updateMessageSendSucceeded':
      case 'updateMessageSendFailed':
        _messageEvents.add(u);
        notifyListeners();
      case 'updateUser':
        final user = _map(u['user']);
        if (user != null) {
          final parsedUser = TgUser.fromJson(user);
          final oldUser = _users[parsedUser.id];
          if (parsedUser.photoPath == null &&
              oldUser != null &&
              oldUser.photoFileId == parsedUser.photoFileId) {
            parsedUser.photoPath = oldUser.photoPath;
          }
          _users[parsedUser.id] = parsedUser;
          ensureUserPhoto(parsedUser);
          if (me != null && me!.id == parsedUser.id) me = parsedUser;
          notifyListeners();
        }
      case 'updateUserStatus':
        final user = _users[_int(u['user_id'])];
        if (user != null) {
          user.statusType = _str(_map(u['status'])?['@type']);
          notifyListeners();
        }
      case 'updateChatFolders':
        final list = u['chat_folders'];
        if (list is List) {
          folders = list
              .map(_map)
              .whereType<TgJson>()
              .map(
                (f) => TgFolder(
                  _int(f['id']),
                  _str(_map(_map(f['name'])?['text'])?['text']).isNotEmpty
                      ? _str(_map(_map(f['name'])?['text'])?['text'])
                      : _str(f['title']),
                ),
              )
              .where((f) => f.id != 0)
              .toList();
          notifyListeners();
        }
      case 'updateChatNotificationSettings':
        final chat = _chats[_int(u['chat_id'])];
        final notif = _map(u['notification_settings']);
        if (chat != null) {
          chat.isMuted =
              notif?['use_default_mute_for'] == false &&
              _int(notif?['mute_for']) > 0;
          notifyListeners();
        }
      case 'updateChatReadOutbox':
        final chat = _chats[_int(u['chat_id'])];
        if (chat != null) {
          chat.lastReadOutboxMessageId = _int(u['last_read_outbox_message_id']);
          notifyListeners();
        }
      case 'updateChatAction':
        final chatId = _int(u['chat_id']);
        final action = _str(_map(u['action'])?['@type']);
        if (action == 'chatActionCancel' || action.isEmpty) {
          typingByChat.remove(chatId);
        } else {
          typingByChat[chatId] = action;
        }
        notifyListeners();
      case 'updateMessageInteractionInfo':
        _messageEvents.add(u);
      case 'updateActiveStories':
        unawaited(loadStoryPosters());
      case 'updateFile':
        final file = _map(u['file']);
        final local = _map(file?['local']);
        if (file != null && local?['is_downloading_completed'] == true) {
          final path = _str(local?['path']);
          final fileId = _int(file['id']);
          for (final chat in _chats.values) {
            if (chat.photoFileId == fileId) chat.photoPath = path;
          }
          for (final user in _users.values) {
            if (user.photoFileId == fileId) user.photoPath = path;
          }
          _messageEvents.add(u);
          notifyListeners();
        }
    }
  }

  Future<void> _onAuthorizationState(TgJson state) async {
    switch (_str(state['@type'])) {
      case 'authorizationStateWaitTdlibParameters':
        await _setParameters();
      case 'authorizationStateWaitPhoneNumber':
        authState = TgAuthState.waitPhone;
        notifyListeners();
      case 'authorizationStateWaitCode':
        final info = _map(state['code_info']);
        codePhoneNumber = _str(info?['phone_number']);
        final type = _map(info?['type']);
        codeType = _str(type?['@type']);
        codeLength = _int(type?['length']);
        if (codeLength <= 0) codeLength = 5;
        codeTimeout = _int(info?['timeout']);
        authState = TgAuthState.waitCode;
        notifyListeners();
      case 'authorizationStateWaitPassword':
        passwordHint = _str(state['password_hint']);
        authState = TgAuthState.waitPassword;
        notifyListeners();
      case 'authorizationStateWaitRegistration':
        authState = TgAuthState.waitRegistration;
        notifyListeners();
      case 'authorizationStateWaitOtherDeviceConfirmation':
        otherDeviceLink = _str(state['link']);
        authState = TgAuthState.waitOtherDevice;
        notifyListeners();
      case 'authorizationStateReady':
        authState = TgAuthState.ready;
        errorMessage = null;
        notifyListeners();
        unawaited(_afterReady());
      case 'authorizationStateLoggingOut':
        authState = TgAuthState.loggingOut;
        notifyListeners();
      case 'authorizationStateClosing':
      case 'authorizationStateClosed':
        authState = TgAuthState.closed;
        me = null;
        _chats.clear();
        _contactIds = [];
        notifyListeners();
        // Allow a fresh login in the same process after logout.
        _client = null;
        await _updatesSub?.cancel();
        _updatesSub = null;
        unawaited(start());
    }
  }

  Future<void> _setParameters() async {
    try {
      var filesDir = '';
      var deviceModel = 'Android';
      var systemVersion = '';
      try {
        final info = await _storageChannel.invokeMapMethod<String, String>(
          'deviceInfo',
        );
        filesDir = info?['filesDir'] ?? '';
        deviceModel = info?['deviceModel'] ?? deviceModel;
        systemVersion = info?['systemVersion'] ?? '';
      } on PlatformException {
        // Non-Android / channel missing: TDLib falls back to cwd.
      } on MissingPluginException {
        // Same fallback.
      }
      await _invoke({
        '@type': 'setTdlibParameters',
        'use_test_dc': false,
        'database_directory': filesDir.isEmpty ? '' : '$filesDir/tdlib_$accountId',
        'files_directory': filesDir.isEmpty ? '' : '$filesDir/tdlib_files_$accountId',
        'database_encryption_key': '',
        'use_file_database': true,
        'use_chat_info_database': true,
        'use_message_database': true,
        'use_secret_chats': false,
        'api_id': tgApiId,
        'api_hash': tgApiHash,
        'system_language_code': 'my',
        'device_model': deviceModel,
        'system_version': systemVersion,
        'application_version': RemoteConfig.appVersion,
      });
    } on TgException catch (e) {
      authState = TgAuthState.error;
      errorMessage = e.burmese;
      notifyListeners();
    }
  }

  Future<void> _afterReady() async {
    // Enforce stored auto-download prefs (default off) every login.
    try {
      await setAutoDownload(
        photos: Store.autoDlPhotos && !Store.powerSaving,
        videos: Store.autoDlVideos && !Store.powerSaving,
        files: Store.autoDlFiles && !Store.powerSaving,
      );
    } catch (_) {}
    try {
      final meJson = await _invoke({'@type': 'getMe'});
      me = TgUser.fromJson(meJson);
      _users[me!.id] = me!;
      ensureUserPhoto(me!);
      notifyListeners();
    } catch (_) {
      // Non-fatal; chat list still loads.
    }
    await loadChats();
    unawaited(ensureXsite());
    unawaited(_prefetchData());
    unawaited(loadContacts());
    unawaited(loadFolders());
    unawaited(loadStoryPosters());
  }

  // --- Auth actions (throw TgException with Burmese message) ---

  Future<void> submitPhone(String phone) async {
    await _invoke({
      '@type': 'setAuthenticationPhoneNumber',
      'phone_number': phone.trim(),
      'settings': {
        '@type': 'phoneNumberAuthenticationSettings',
        'allow_flash_call': false,
        'allow_missed_call': false,
        'is_current_phone_number': false,
        'allow_sms_retriever_api': false,
      },
    });
  }

  Future<void> submitCode(String code) async {
    await _invoke({'@type': 'checkAuthenticationCode', 'code': code.trim()});
  }

  Future<void> resendCode() async {
    await _invoke({
      '@type': 'resendAuthenticationCode',
      'reason': {'@type': 'resendCodeReasonUserRequest'},
    });
  }

  Future<void> submitPassword(String password) async {
    await _invoke({
      '@type': 'checkAuthenticationPassword',
      'password': password,
    });
  }

  Future<void> register(String firstName, String lastName) async {
    await _invoke({
      '@type': 'registerUser',
      'first_name': firstName.trim(),
      'last_name': lastName.trim(),
      'disable_notification': false,
    });
  }

  Future<void> logOut() async {
    await _invoke({'@type': 'logOut'});
  }

  // --- Chats / history / sending ---

  /// Resolve @xsitemm channel for the joined-look top row. Never
  /// joins silently; tapping opens preview with explicit Join bar.
  Future<void> ensureXsite() async {
    if (!isReady || _xsiteResolving || xsiteChat != null) return;
    _xsiteResolving = true;
    try {
      final chat = await searchPublicChat('xsitemm');
      if (chat != null && chat.isChannel) {
        xsiteChatId = chat.id;
        ensureChatPhoto(chat);
        notifyListeners();
      }
    } catch (_) {
      // Synthetic top row still shows; tap retries resolve.
    } finally {
      _xsiteResolving = false;
    }
  }

  bool _prefetching = false;

  /// Background prefetch on entry so images show instantly.
  /// Avatars/story thumbs/News thumbnails only — group/channel
  /// message media still respects auto-download OFF (tap to load).
  /// TDLib file database persists downloads across launches.
  Future<void> _prefetchData() async {
    if (_prefetching || !isReady) return;
    _prefetching = true;
    try {
      _ensureAllPhotos();
      await loadStoryPosters();
      for (final poster in storyPosters.take(20)) {
        try {
          final stories = await activeStoriesOf(poster.chatId);
          for (final story in stories) {
            if (story.photoFileId != null && story.photoPath == null) {
              unawaited(downloadFile(story.photoFileId!, priority: 12));
            }
          }
        } catch (_) {}
      }
      final feed = await fetchNewsFeed(maxChannels: 16, perChannel: 4);
      for (final item in feed) {
        ensureChatPhoto(item.channel);
        final fid = item.message.photoFileId;
        if (fid != null && item.message.photoPath == null) {
          unawaited(
            downloadFile(fid, priority: 8).then((path) {
              if (path != null) {
                item.message.photoPath = path;
                notifyListeners();
              }
            }),
          );
        }
      }
    } catch (_) {
      // Prefetch is best-effort; UI loads on demand regardless.
    } finally {
      _prefetching = false;
    }
  }

  Future<void> loadChats() async {
    if (!isReady || chatsLoading) return;
    chatsLoading = true;
    notifyListeners();
    try {
      // loadChats streams updateNewChat; getChats returns the ordered ids.
      try {
        await _invoke({
          '@type': 'loadChats',
          'chat_list': {'@type': 'chatListMain'},
          'limit': 100,
        });
      } on TgException catch (e) {
        if (e.code != 404) rethrow; // 404 = all chats already loaded
      }
      final res = await _invoke({
        '@type': 'getChats',
        'chat_list': {'@type': 'chatListMain'},
        'limit': 100,
      });
      final ids = (res['chat_ids'] as List? ?? const [])
          .map(_int)
          .where((id) => !_chats.containsKey(id))
          .toList();
      for (var i = 0; i < ids.length; i += 20) {
        await Future.wait(
          ids.skip(i).take(20).map((id) async {
            try {
              final chat = await _invoke({'@type': 'getChat', 'chat_id': id});
              _chats[id] = TgChat.fromJson(chat);
            ensureChatPhoto(_chats[id]!);
            } catch (_) {}
          }),
        );
      }
    } catch (e) {
      errorMessage = e is TgException ? e.burmese : '$e';
    } finally {
      chatsLoading = false;
      _ensureAllPhotos();
      notifyListeners();
    }
  }

  /// Newest-first page of history. Pass [fromMessageId] = oldest known id
  /// to page older messages.
  Future<List<TgMessage>> chatHistory(
    int chatId, {
    int fromMessageId = 0,
    int limit = 50,
  }) async {
    final res = await _invoke({
      '@type': 'getChatHistory',
      'chat_id': chatId,
      'from_message_id': fromMessageId,
      'offset': 0,
      'limit': limit,
      'only_local': false,
    });
    final messages = res['messages'];
    if (messages is! List) return const [];
    return messages
        .map(_map)
        .whereType<TgJson>()
        .map(TgMessage.fromJson)
        .toList();
  }

  Future<TgMessage> sendText(int chatId, String text) async {
    final res = await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'input_message_content': {
        '@type': 'inputMessageText',
        'text': {'@type': 'formattedText', 'text': text, 'entities': []},
        'clear_draft': true,
      },
    });
    return TgMessage.fromJson(res);
  }

  Future<void> openChat(int chatId) async {
    try {
      await _invoke({'@type': 'openChat', 'chat_id': chatId});
    } catch (_) {}
  }

  Future<void> closeChat(int chatId) async {
    try {
      await _invoke({'@type': 'closeChat', 'chat_id': chatId});
    } catch (_) {}
  }

  Future<void> markRead(int chatId, List<int> messageIds) async {
    if (messageIds.isEmpty) return;
    try {
      await _invoke({
        '@type': 'viewMessages',
        'chat_id': chatId,
        'message_ids': messageIds,
        'force_read': true,
      });
    } catch (_) {}
  }

  /// Downloads a file synchronously and returns its local path (or null).
  Future<String?> downloadFile(int fileId, {int priority = 16}) async {
    try {
      final res = await _invoke({
        '@type': 'downloadFile',
        'file_id': fileId,
        'priority': priority,
        'offset': 0,
        'limit': 0,
        'synchronous': true,
      });
      final local = _map(res['local']);
      final path = _str(local?['path']);
      if (path.isEmpty || local?['is_downloading_completed'] != true) {
        return null;
      }
      return path;
    } catch (_) {
      return null;
    }
  }

  Future<TgUser?> ensureUser(int userId) async {
    final cached = _users[userId];
    if (cached != null) return cached;
    try {
      final res = await _invoke({'@type': 'getUser', 'user_id': userId});
      final user = TgUser.fromJson(res);
      _users[userId] = user;
      ensureUserPhoto(user);
      notifyListeners();
      return user;
    } catch (_) {
      return null;
    }
  }

  Future<TgChat> createPrivateChat(int userId) async {
    final res = await _invoke({
      '@type': 'createPrivateChat',
      'user_id': userId,
      'force': false,
    });
    final chat = TgChat.fromJson(res);
    _chats[chat.id] = chat;
    ensureChatPhoto(chat);
    notifyListeners();
    return chat;
  }

  /// Server-side search for a public @username; returns the chat or null.
  Future<TgChat?> searchPublicChat(String username) async {
    final res = await _invoke({
      '@type': 'searchPublicChat',
      'username': username.replaceFirst('@', ''),
    });
    final chat = TgChat.fromJson(res);
    _chats[chat.id] = chat;
    ensureChatPhoto(chat);
    notifyListeners();
    return chat;
  }

  /// Subscribed channels from the main chat list, most recent first.
  List<TgChat> get channels =>
      chats.where((c) => c.isChannel).toList(growable: false);

  /// News feed: latest posts from subscribed channels, newest first.
  /// Reads each channel's real TDLib history (batched, bounded) — no
  /// separate news server and no invented posts.
  Future<List<TgFeedItem>> fetchNewsFeed({
    int maxChannels = 24,
    int perChannel = 6,
    int maxItems = 80,
    List<int>? onlyChannelIds,
  }) async {
    if (!isReady) return const [];
    if (chats.isEmpty) await loadChats();
    var pool = channels;
    if (onlyChannelIds != null) {
      // Added channels may not be in the loaded main list yet; resolve
      // them by id so their posts still show.
      for (final id in onlyChannelIds) {
        if (!_chats.containsKey(id)) {
          try {
            final chat = await _invoke({'@type': 'getChat', 'chat_id': id});
            _chats[id] = TgChat.fromJson(chat);
            ensureChatPhoto(_chats[id]!);
          } catch (_) {}
        }
      }
      pool = onlyChannelIds
          .map((id) => _chats[id])
          .whereType<TgChat>()
          .toList();
    }
    final targets = pool.take(maxChannels).toList();
    for (final c in targets) { ensureChatPhoto(c); }
    final items = <TgFeedItem>[];
    for (var i = 0; i < targets.length; i += 6) {
      final batch = targets.skip(i).take(6);
      final results = await Future.wait(
        batch.map((channel) async {
          try {
            final history = await chatHistory(channel.id, limit: perChannel);
            return history
                .where((m) => m.preview.isNotEmpty || m.photoFileId != null)
                .map((m) => TgFeedItem(channel: channel, message: m))
                .toList();
          } catch (_) {
            return const <TgFeedItem>[];
          }
        }),
      );
      for (final r in results) {
        items.addAll(r);
      }
    }
    items.sort((a, b) => b.message.date.compareTo(a.message.date));
    return items.take(maxItems).toList(growable: false);
  }

  /// Create a real Telegram channel (supergroup with is_channel).
  Future<TgChat> createChannel(String title, {String description = ''}) async {
    final res = await _invoke({
      '@type': 'createNewSupergroupChat',
      'title': title.trim(),
      'is_channel': true,
      'description': description.trim(),
      'location': null,
      'message_auto_delete_time': 0,
      'for_import': false,
    });
    final chat = TgChat.fromJson(res);
    chat.isChannel = true;
    _chats[chat.id] = chat;
    ensureChatPhoto(chat);
    notifyListeners();
    return chat;
  }

  /// Create a real Telegram group (supergroup) and add chosen contacts.
  /// Member-add failures are reported honestly via the returned record:
  /// the group still exists, [failedUserIds] lists who could not be added.
  Future<({TgChat chat, List<int> failedUserIds})> createGroup(
    String title, {
    String description = '',
    List<int> memberUserIds = const [],
  }) async {
    final res = await _invoke({
      '@type': 'createNewSupergroupChat',
      'title': title.trim(),
      'is_channel': false,
      'description': description.trim(),
      'location': null,
      'message_auto_delete_time': 0,
      'for_import': false,
    });
    final chat = TgChat.fromJson(res);
    _chats[chat.id] = chat;
    ensureChatPhoto(chat);
    notifyListeners();
    final failed = <int>[];
    if (memberUserIds.isNotEmpty) {
      try {
        await _invoke({
          '@type': 'addChatMembers',
          'chat_id': chat.id,
          'user_ids': memberUserIds,
        });
      } catch (_) {
        // Batch failed (e.g. one privacy-restricted user): retry singly so
        // the rest still get in, and report exactly who failed.
        for (final userId in memberUserIds) {
          try {
            await _invoke({
              '@type': 'addChatMember',
              'chat_id': chat.id,
              'user_id': userId,
              'forward_limit': 0,
            });
          } catch (_) {
            failed.add(userId);
          }
        }
      }
    }
    return (chat: chat, failedUserIds: failed);
  }

  /// Add a contact by phone number via TDLib addContact. Returns the user
  /// (id may be 0 when the number has no Telegram account yet).
  Future<TgUser> addContactByPhone({
    required String phoneNumber,
    required String firstName,
    String lastName = '',
    bool sharePhoneNumber = false,
  }) async {
    final res = await _invoke({
      '@type': 'addContact',
      'contact': {
        '@type': 'contact',
        'phone_number': phoneNumber.trim(),
        'first_name': firstName.trim(),
        'last_name': lastName.trim(),
        'vcard': '',
        'user_id': 0,
      },
      'share_phone_number': sharePhoneNumber,
    });
    final user = TgUser.fromJson(res);
    if (user.id != 0) {
      _users[user.id] = user;
      if (!_contactIds.contains(user.id)) _contactIds.add(user.id);
    }
    notifyListeners();
    unawaited(loadContacts());
    return user;
  }

  // --- Contacts ---

  Future<void> loadContacts() async {
    if (!isReady || contactsLoading) return;
    contactsLoading = true;
    notifyListeners();
    try {
      final res = await _invoke({'@type': 'getContacts'});
      _contactIds = (res['user_ids'] as List? ?? const []).map(_int).toList();
      final missing = _contactIds
          .where((id) => !_users.containsKey(id))
          .toList();
      for (var i = 0; i < missing.length; i += 20) {
        await Future.wait(missing.skip(i).take(20).map((id) => ensureUser(id)));
      }
    } catch (e) {
      errorMessage = e is TgException ? e.burmese : '$e';
    } finally {
      contactsLoading = false;
      notifyListeners();
    }
  }

  // --- Message actions / media sending ---

  /// Minimal markdown -> TDLib entities: **bold**, *italic*, `code`,
  /// ||spoiler||, __underline__, ~~strikethrough~~.
  Map<String, dynamic> _formatted(String text) {
    final entities = <Map<String, dynamic>>[];
    var out = '';
    var i = 0;
    const markers = [
      ('**', 'textEntityTypeBold'),
      ('||', 'textEntityTypeSpoiler'),
      ('__', 'textEntityTypeUnderline'),
      ('~~', 'textEntityTypeStrikethrough'),
      ('`', 'textEntityTypeCode'),
      ('*', 'textEntityTypeItalic'),
    ];
    while (i < text.length) {
      var matched = false;
      for (final (mark, type) in markers) {
        if (text.startsWith(mark, i)) {
          final end = text.indexOf(mark, i + mark.length);
          if (end > i + mark.length) {
            final inner = text.substring(i + mark.length, end);
            entities.add({
              '@type': 'textEntity',
              'offset': out.length,
              'length': inner.length,
              'type': {'@type': type},
            });
            out += inner;
            i = end + mark.length;
            matched = true;
            break;
          }
        }
      }
      if (!matched) {
        out += text[i];
        i++;
      }
    }
    return {'@type': 'formattedText', 'text': out, 'entities': entities};
  }

  Future<TgMessage> sendTextReply(
    int chatId,
    String text,
    int replyToMessageId,
  ) async {
    final res = await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      if (replyToMessageId != 0)
        'reply_to': {
          '@type': 'inputMessageReplyToMessage',
          'message_id': replyToMessageId,
        },
      'input_message_content': {
        '@type': 'inputMessageText',
        'text': _formatted(text),
        'clear_draft': true,
      },
    });
    return TgMessage.fromJson(res);
  }

  /// Send a local file as photo/video/voice/audio/document by kind.
  /// [kind]: photo|video|voice|audio|document
  Future<TgMessage> sendMediaFile(
    int chatId,
    String path, {
    required String kind,
    String caption = '',
    int duration = 0,
    int replyToMessageId = 0,
  }) async {
    final file = {'@type': 'inputFileLocal', 'path': path};
    final cap = _formatted(caption);
    final content = switch (kind) {
      'photo' => {
        '@type': 'inputMessagePhoto',
        'photo': file,
        'caption': cap,
        'show_caption_above_media': false,
        'self_destruct_type': null,
        'has_spoiler': false,
      },
      'video' => {
        '@type': 'inputMessageVideo',
        'video': file,
        'caption': cap,
        'show_caption_above_media': false,
        'self_destruct_type': null,
        'has_spoiler': false,
        'supports_streaming': true,
      },
      'voice' => {
        '@type': 'inputMessageVoiceNote',
        'voice_note': file,
        'duration': duration,
        'waveform': '',
        'caption': cap,
        'self_destruct_type': null,
      },
      'audio' => {
        '@type': 'inputMessageAudio',
        'audio': file,
        'caption': cap,
      },
      _ => {
        '@type': 'inputMessageDocument',
        'document': file,
        'caption': cap,
      },
    };
    final res = await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      if (replyToMessageId != 0)
        'reply_to': {
          '@type': 'inputMessageReplyToMessage',
          'message_id': replyToMessageId,
        },
      'input_message_content': content,
    });
    return TgMessage.fromJson(res);
  }

  Future<void> editMessageText(int chatId, int messageId, String text) async {
    await _invoke({
      '@type': 'editMessageText',
      'chat_id': chatId,
      'message_id': messageId,
      'input_message_content': {
        '@type': 'inputMessageText',
        'text': _formatted(text),
        'clear_draft': false,
      },
    });
  }

  Future<void> deleteMessages(
    int chatId,
    List<int> messageIds, {
    bool revoke = true,
  }) async {
    await _invoke({
      '@type': 'deleteMessages',
      'chat_id': chatId,
      'message_ids': messageIds,
      'revoke': revoke,
    });
  }

  Future<void> forwardMessages(
    int toChatId,
    int fromChatId,
    List<int> messageIds,
  ) async {
    await _invoke({
      '@type': 'forwardMessages',
      'chat_id': toChatId,
      'from_chat_id': fromChatId,
      'message_ids': messageIds,
      'send_copy': false,
      'remove_caption': false,
    });
  }

  Future<void> pinMessage(int chatId, int messageId) async {
    await _invoke({
      '@type': 'pinChatMessage',
      'chat_id': chatId,
      'message_id': messageId,
      'disable_notification': false,
      'only_for_self': false,
    });
  }

  Future<void> unpinMessage(int chatId, int messageId) async {
    await _invoke({
      '@type': 'unpinChatMessage',
      'chat_id': chatId,
      'message_id': messageId,
    });
  }

  Future<TgMessage?> pinnedMessage(int chatId) async {
    try {
      final res = await _invoke({
        '@type': 'getChatPinnedMessage',
        'chat_id': chatId,
      });
      return TgMessage.fromJson(res);
    } catch (_) {
      return null;
    }
  }

  Future<void> addReaction(int chatId, int messageId, String emoji) async {
    await _invoke({
      '@type': 'addMessageReaction',
      'chat_id': chatId,
      'message_id': messageId,
      'reaction_type': {'@type': 'reactionTypeEmoji', 'emoji': emoji},
      'is_big': false,
      'update_recent_reactions': true,
    });
  }

  Future<void> removeReaction(int chatId, int messageId, String emoji) async {
    await _invoke({
      '@type': 'removeMessageReaction',
      'chat_id': chatId,
      'message_id': messageId,
      'reaction_type': {'@type': 'reactionTypeEmoji', 'emoji': emoji},
    });
  }

  Future<void> sendTyping(int chatId) async {
    try {
      await _invoke({
        '@type': 'sendChatAction',
        'chat_id': chatId,
        'action': {'@type': 'chatActionTyping'},
      });
    } catch (_) {}
  }

  /// Global message search (TDLib searchMessages). Returns [] on error
  /// (older TDLib) so chat-title search still works.
  Future<List<TgMessage>> searchMessagesGlobal(String query) async {
    try {
      final res = await _invoke({
        '@type': 'searchMessages',
        'chat_list': {'@type': 'chatListMain'},
        'query': query,
        'offset': '',
        'limit': 30,
        'filter': null,
        'min_date': 0,
        'max_date': 0,
      });
      final list = res['messages'];
      if (list is! List) return const [];
      return list
          .map(_map)
          .whereType<TgJson>()
          .map(TgMessage.fromJson)
          .toList();
    } catch (_) {
      return const [];
    }
  }

  Future<List<TgMessage>> searchMessagesInChat(
    int chatId,
    String query,
  ) async {
    try {
      final res = await _invoke({
        '@type': 'searchChatMessages',
        'chat_id': chatId,
        'query': query,
        'sender_id': null,
        'from_message_id': 0,
        'offset': 0,
        'limit': 50,
        'filter': null,
        'message_thread_id': 0,
      });
      final list = res['messages'];
      if (list is! List) return const [];
      return list
          .map(_map)
          .whereType<TgJson>()
          .map(TgMessage.fromJson)
          .toList();
    } catch (_) {
      return const [];
    }
  }

  // --- Chat actions ---

  Future<void> setChatMuted(int chatId, bool muted) async {
    await _invoke({
      '@type': 'setChatNotificationSettings',
      'chat_id': chatId,
      'notification_settings': {
        '@type': 'chatNotificationSettings',
        'use_default_mute_for': false,
        'mute_for': muted ? 2147483647 : 0,
        'use_default_sound': true,
        'sound_id': 0,
        'use_default_show_preview': true,
        'show_preview': true,
        'use_default_mute_stories': true,
        'mute_stories': false,
        'use_default_story_sound': true,
        'story_sound_id': 0,
        'use_default_show_story_poster': true,
        'show_story_poster': true,
        'use_default_disable_pinned_message_notifications': true,
        'disable_pinned_message_notifications': false,
        'use_default_disable_mention_notifications': true,
        'disable_mention_notifications': false,
      },
    });
    _chats[chatId]?.isMuted = muted;
    notifyListeners();
  }

  Future<void> toggleChatPinned(int chatId, bool pinned) async {
    await _invoke({
      '@type': 'toggleChatIsPinned',
      'chat_list': {'@type': 'chatListMain'},
      'chat_id': chatId,
      'is_pinned': pinned,
    });
    _chats[chatId]?.isPinned = pinned;
    notifyListeners();
  }

  Future<void> setChatArchived(int chatId, bool archived) async {
    await _invoke({
      '@type': 'addChatToList',
      'chat_id': chatId,
      'chat_list': archived
          ? {'@type': 'chatListArchive'}
          : {'@type': 'chatListMain'},
    });
    _chats[chatId]?.isArchived = archived;
    notifyListeners();
  }

  Future<void> toggleChatMarkedUnread(int chatId, bool unread) async {
    await _invoke({
      '@type': 'toggleChatIsMarkedAsUnread',
      'chat_id': chatId,
      'is_marked_as_unread': unread,
    });
  }

  Future<void> deleteChatHistory(int chatId) async {
    await _invoke({
      '@type': 'deleteChatHistory',
      'chat_id': chatId,
      'remove_from_chat_list': true,
      'revoke': false,
    });
    _chats.remove(chatId);
    notifyListeners();
  }

  Future<void> leaveChat(int chatId) async {
    await _invoke({'@type': 'leaveChat', 'chat_id': chatId});
  }

  Future<void> joinChat(int chatId) async {
    await _invoke({'@type': 'joinChat', 'chat_id': chatId});
  }

  Future<void> setUserBlocked(int userId, bool blocked) async {
    await _invoke({
      '@type': 'toggleMessageSenderIsBlocked',
      'sender_id': {'@type': 'messageSenderUser', 'user_id': userId},
      'is_blocked': blocked,
    });
  }

  Future<List<TgUser>> blockedUsers() async {
    final res = await _invoke({
      '@type': 'getBlockedMessageSenders',
      'block_list': {'@type': 'blockListMain'},
      'offset': 0,
      'limit': 100,
    });
    final senders = res['senders'];
    final users = <TgUser>[];
    if (senders is List) {
      for (final s in senders) {
        final sm = _map(s);
        if (sm?['@type'] == 'messageSenderUser') {
          final u = await ensureUser(_int(sm?['user_id']));
          if (u != null) users.add(u);
        }
      }
    }
    return users;
  }

  Future<void> loadArchivedChats() async {
    try {
      try {
        await _invoke({
          '@type': 'loadChats',
          'chat_list': {'@type': 'chatListArchive'},
          'limit': 100,
        });
      } on TgException catch (e) {
        if (e.code != 404) rethrow;
      }
      final res = await _invoke({
        '@type': 'getChats',
        'chat_list': {'@type': 'chatListArchive'},
        'limit': 100,
      });
      final ids = (res['chat_ids'] as List? ?? const []).map(_int).toList();
      for (final id in ids) {
        if (!_chats.containsKey(id)) {
          try {
            final chat = await _invoke({'@type': 'getChat', 'chat_id': id});
            _chats[id] = TgChat.fromJson(chat);
            ensureChatPhoto(_chats[id]!);
          } catch (_) {}
        }
      }
      notifyListeners();
    } catch (_) {}
  }

  // --- Folders ---

  Future<void> loadFolders() async {
    try {
      final res = await _invoke({'@type': 'getChatFolders'});
      final list = res['chat_folders'];
      if (list is List) {
        folders = list
            .map(_map)
            .whereType<TgJson>()
            .map(
              (f) => TgFolder(
                _int(f['id']),
                _str(_map(_map(f['name'])?['text'])?['text']),
              ),
            )
            .where((f) => f.id != 0 && f.title.isNotEmpty)
            .toList();
        notifyListeners();
      }
    } catch (_) {}
  }

  // --- Stories ---

  Future<void> loadStoryPosters() async {
    if (!isReady) return;
    try {
      final res = await _invoke({
        '@type': 'getActiveStories',
        'story_list': {'@type': 'storyListMain'},
      });
      final list = res['stories'];
      if (list is List) {
        storyPosters = list
            .map(_map)
            .whereType<TgJson>()
            .map(
              (s) => TgStoryPoster(
                _int(s['poster_chat_id']),
                _int(s['total_count']),
                _int(s['unread_count']),
              ),
            )
            .where((s) => s.chatId != 0)
            .toList();
        notifyListeners();
        // Poster chats may not be in the main list yet — resolve them
        // (and their avatars) or the row silently hides every story.
        for (final poster in storyPosters) {
          final chat = _chats[poster.chatId];
          if (chat != null) {
            ensureChatPhoto(chat);
          } else {
            unawaited(() async {
              try {
                final j = await _invoke({
                  '@type': 'getChat',
                  'chat_id': poster.chatId,
                });
                final parsed = TgChat.fromJson(j);
                _chats[parsed.id] = parsed;
                ensureChatPhoto(parsed);
                notifyListeners();
              } catch (_) {}
            }());
          }
        }
      }
    } catch (_) {}
  }

  Future<List<TgStory>> activeStoriesOf(int posterChatId) async {
    final res = await _invoke({
      '@type': 'getChatActiveStories',
      'chat_id': posterChatId,
    });
    final list = res['stories'];
    final out = <TgStory>[];
    if (list is List) {
      for (final s in list) {
        final sm = _map(s);
        if (sm == null) continue;
        out.add(_storyFromJson(sm, posterChatId));
      }
    }
    return out;
  }

  TgStory _storyFromJson(TgJson sm, int posterChatId) {
    final content = _map(sm['content']);
    final isVideo = content?['@type'] == 'storyContentVideo';
    int? fileId;
    String? path;
    Uint8List? mini;
    if (isVideo) {
      final v = _map(content?['video']);
      final f = _map(v?['video']);
      fileId = f == null ? null : _int(f['id']);
      mini = _decodeMini(_str(_map(v?['minithumbnail'])?['data']));
    } else {
      final p = _map(content?['photo']);
      final sizes = p?['sizes'];
      TgJson? best;
      if (sizes is List && sizes.isNotEmpty) {
        for (final s in sizes) {
          final m = _map(s);
          if (m != null && (m['type'] == 'x' || m['type'] == 'm')) best = m;
        }
        best ??= _map(sizes.last);
      }
      final f = _map(best?['photo']);
      fileId = f == null ? null : _int(f['id']);
      final local = _map(f?['local']);
      if (_str(local?['path']).isNotEmpty &&
          local?['is_downloading_completed'] == true) {
        path = _str(local?['path']);
      }
      mini = _decodeMini(_str(_map(p?['minithumbnail'])?['data']));
    }
    return TgStory(
      id: _int(sm['id']),
      posterChatId: posterChatId,
      date: _int(sm['date']),
      isVideo: isVideo,
      photoFileId: fileId,
      photoPath: path,
      miniThumb: mini,
      caption: _str(_map(sm['caption'])?['text']),
    );
  }

  Future<void> viewStories(int posterChatId, List<int> storyIds) async {
    try {
      await _invoke({
        '@type': 'viewStories',
        'story_poster_chat_id': posterChatId,
        'story_ids': storyIds,
      });
    } catch (_) {}
  }

  Future<bool> canPostStory() async {
    try {
      final res = await _invoke({'@type': 'canPostStory'});
      return res['@type'] == 'canPostStoryResultOk';
    } catch (_) {
      return false;
    }
  }

  Future<void> postPhotoStory(String path, {String caption = ''}) async {
    await _invoke({
      '@type': 'postStory',
      'chat_id': me?.id ?? 0,
      'content': {
        '@type': 'inputStoryContentPhoto',
        'photo': {'@type': 'inputFileLocal', 'path': path},
        'added_sticker_file_ids': [],
      },
      'areas': null,
      'caption': _formatted(caption),
      'privacy_settings': {'@type': 'storyPrivacySettingsEveryone'},
      'album_ids': [],
      'period': 86400,
      'from_story_full_id': null,
      'is_posted_to_chat_page': false,
      'protect_content': false,
    });
  }

  // --- Profile / privacy / sessions ---

  Future<void> setMyName(String firstName, String lastName) async {
    await _invoke({
      '@type': 'setName',
      'first_name': firstName.trim(),
      'last_name': lastName.trim(),
    });
  }

  Future<void> setMyBio(String bio) async {
    await _invoke({'@type': 'setBio', 'bio': bio.trim()});
  }

  Future<String> myBio() async {
    try {
      final res = await _invoke({
        '@type': 'getUserFullInfo',
        'user_id': me?.id ?? 0,
      });
      return _str(_map(res['bio'])?['text']);
    } catch (_) {
      return '';
    }
  }

  Future<void> setMyUsername(String username) async {
    await _invoke({
      '@type': 'setUsername',
      'username': username.trim().replaceFirst('@', ''),
    });
  }

  Future<void> setMyProfilePhoto(String path) async {
    await _invoke({
      '@type': 'setProfilePhoto',
      'photo': {
        '@type': 'inputChatPhotoStatic',
        'photo': {'@type': 'inputFileLocal', 'path': path},
      },
      'is_public': false,
    });
  }

  /// setting: userPrivacySettingShowStatus|ShowPhoneNumber|
  /// ShowProfilePhoto|ShowLinkInForwardedMessages|AllowCalls|
  /// AllowPeerToPeerCalls|AllowFindingByPhoneNumber
  /// rule: everyone|contacts|nobody
  Future<String?> getPrivacyRule(String setting) async {
    try {
      final res = await _invoke({
        '@type': 'getUserPrivacySettingRules',
        'setting': {'@type': setting},
      });
      final rules = res['rules'];
      if (rules is List && rules.isNotEmpty) {
        final first = _map(rules.first);
        return switch (_str(first?['@type'])) {
          'userPrivacySettingRuleAllowAll' => 'everyone',
          'userPrivacySettingRuleAllowContacts' => 'contacts',
          'userPrivacySettingRuleRestrictAll' => 'nobody',
          _ => 'custom',
        };
      }
    } catch (_) {}
    return null;
  }

  Future<void> setPrivacyRule(String setting, String rule) async {
    final ruleJson = switch (rule) {
      'contacts' => {'@type': 'userPrivacySettingRuleAllowContacts'},
      'nobody' => {'@type': 'userPrivacySettingRuleRestrictAll'},
      _ => {'@type': 'userPrivacySettingRuleAllowAll'},
    };
    await _invoke({
      '@type': 'setUserPrivacySettingRules',
      'setting': {'@type': setting},
      'rules': {
        '@type': 'userPrivacySettingRules',
        'rules': [ruleJson],
      },
    });
  }

  Future<List<TgJson>> activeSessions() async {
    final res = await _invoke({'@type': 'getActiveSessions'});
    final list = res['sessions'];
    if (list is! List) return const [];
    return list.map(_map).whereType<TgJson>().toList();
  }

  Future<void> terminateSession(int sessionId) async {
    await _invoke({'@type': 'terminateSession', 'session_id': sessionId});
  }

  Future<void> terminateOtherSessions() async {
    await _invoke({'@type': 'terminateAllOtherSessions'});
  }

  // --- Scheduled / poll / location / contact / sticker / GIF ---

  Future<void> sendScheduledText(int chatId, String text, int sendDate) async {
    await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'options': {
        '@type': 'messageSendOptions',
        'disable_notification': false,
        'from_background': false,
        'protect_content': false,
        'scheduling_state': {
          '@type': 'messageSchedulingStateSendAtDate',
          'send_date': sendDate,
        },
      },
      'input_message_content': {
        '@type': 'inputMessageText',
        'text': _formatted(text),
        'clear_draft': true,
      },
    });
  }

  Future<List<TgMessage>> scheduledMessages(int chatId) async {
    try {
      final res = await _invoke({
        '@type': 'getChatScheduledMessages',
        'chat_id': chatId,
      });
      final list = res['messages'];
      if (list is! List) return const [];
      return list
          .map(_map)
          .whereType<TgJson>()
          .map(TgMessage.fromJson)
          .toList();
    } catch (_) {
      return const [];
    }
  }

  Future<void> sendPoll(
    int chatId, {
    required String question,
    required List<String> options,
    bool isAnonymous = true,
    bool allowsMultiple = false,
  }) async {
    await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'input_message_content': {
        '@type': 'inputMessagePoll',
        'question': _formatted(question),
        'options': options.map(_formatted).toList(),
        'is_anonymous': isAnonymous,
        'type': allowsMultiple
            ? {
                '@type': 'pollTypeRegular',
                'allow_multiple_answers': true,
              }
            : {
                '@type': 'pollTypeRegular',
                'allow_multiple_answers': false,
              },
        'open_period': 0,
        'close_date': 0,
        'is_closed': false,
      },
    });
  }

  Future<void> votePoll(int chatId, int messageId, List<int> optionIds) async {
    await _invoke({
      '@type': 'setPollAnswer',
      'chat_id': chatId,
      'message_id': messageId,
      'option_ids': optionIds,
    });
  }

  Future<void> stopPoll(int chatId, int messageId) async {
    await _invoke({
      '@type': 'stopPoll',
      'chat_id': chatId,
      'message_id': messageId,
      'reply_markup': null,
    });
  }

  Future<TgMessage> sendLocation(
    int chatId,
    double latitude,
    double longitude,
  ) async {
    final res = await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'input_message_content': {
        '@type': 'inputMessageLocation',
        'location': {
          '@type': 'location',
          'latitude': latitude,
          'longitude': longitude,
          'horizontal_accuracy': 0.0,
        },
        'live_period': 0,
        'heading': 0,
        'proximity_alert_radius': 0,
      },
    });
    return TgMessage.fromJson(res);
  }

  Future<TgMessage> sendContactCard(int chatId, TgUser user) async {
    final res = await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'input_message_content': {
        '@type': 'inputMessageContact',
        'contact': {
          '@type': 'contact',
          'phone_number': user.phoneNumber,
          'first_name': user.firstName,
          'last_name': user.lastName,
          'vcard': '',
          'user_id': user.id,
        },
      },
    });
    return TgMessage.fromJson(res);
  }

  /// Recent + favorite stickers as (fileId, emoji, thumbFileId, remoteId).
  Future<List<({int fileId, String emoji, int thumbFileId, String remoteId})>>
  recentStickers() async {
    final out = <({int fileId, String emoji, int thumbFileId, String remoteId})>[];
    for (final req in [
      {'@type': 'getRecentStickers', 'is_attached': false},
      {'@type': 'getFavoriteStickers'},
    ]) {
      try {
        final res = await _invoke(req);
        final list = res['stickers'];
        if (list is List) {
          for (final st in list) {
            final sm = _map(st);
            if (sm == null) continue;
            final file = _map(sm['sticker']);
            final thumb = _map(_map(sm['thumbnail'])?['file']);
            final remote = _map(file?['remote']);
            final item = (
              fileId: _int(file?['id']),
              emoji: _str(sm['emoji']),
              thumbFileId: _int(thumb?['id']),
              remoteId: _str(remote?['id']),
            );
            if (item.remoteId.isNotEmpty &&
                !out.any((e) => e.remoteId == item.remoteId)) {
              out.add(item);
            }
          }
        }
      } catch (_) {}
    }
    return out;
  }

  Future<void> sendStickerByRemoteId(int chatId, String remoteId) async {
    await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'input_message_content': {
        '@type': 'inputMessageSticker',
        'sticker': {'@type': 'inputFileRemote', 'id': remoteId},
        'thumbnail': null,
        'width': 512,
        'height': 512,
        'emoji': '',
      },
    });
  }

  /// GIF search via TDLib searchAnimations.
  Future<List<({int thumbFileId, String remoteId, String fileName})>>
  searchGifs(String query) async {
    try {
      final res = await _invoke({
        '@type': 'searchAnimations',
        'query': query,
        'offset': '',
        'limit': 24,
      });
      final list = res['animations'];
      if (list is! List) return const [];
      return list
          .map(_map)
          .whereType<TgJson>()
          .map((a) {
            final file = _map(a['animation']);
            final thumb = _map(_map(a['thumbnail'])?['file']);
            return (
              thumbFileId: _int(thumb?['id']),
              remoteId: _str(_map(file?['remote'])?['id']),
              fileName: _str(a['file_name']),
            );
          })
          .where((g) => g.remoteId.isNotEmpty)
          .toList();
    } catch (_) {
      return const [];
    }
  }

  Future<void> sendGifByRemoteId(int chatId, String remoteId) async {
    await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'input_message_content': {
        '@type': 'inputMessageAnimation',
        'animation': {'@type': 'inputFileRemote', 'id': remoteId},
        'thumbnail': null,
        'duration': 0,
        'width': 0,
        'height': 0,
        'caption': _formatted(''),
        'show_caption_above_media': false,
        'has_spoiler': false,
      },
    });
  }

  Future<void> sendDice(int chatId, String emoji) async {
    await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'input_message_content': {'@type': 'inputMessageDice', 'emoji': emoji},
    });
  }


  Future<void> setTwoStepPassword(String oldPassword, String newPassword, String hint) async {
    await _invoke({
      '@type': 'setPassword',
      'old_password': oldPassword,
      'new_password': newPassword,
      'new_hint': hint,
      'set_recovery_email_address': false,
      'new_recovery_email_address': '',
    });
  }

  Future<void> setChatAutoDelete(int chatId, int seconds) async {
    await _invoke({
      '@type': 'setChatMessageAutoDeleteTime',
      'chat_id': chatId,
      'message_auto_delete_time': seconds,
    });
  }

  // --- News discovery + comments ---

  /// Recommended chats (TDLib getRecommendedChats). Returns channels the
  /// user is not subscribed to yet, for News "For you" discovery.
  Future<List<TgChat>> recommendedChannels() async {
    try {
      final res = await _invoke({'@type': 'getRecommendedChats'});
      final ids = (res['chat_ids'] as List? ?? const []).map(_int).toList();
      final out = <TgChat>[];
      for (final id in ids.take(20)) {
        var chat = _chats[id];
        if (chat == null) {
          try {
            final j = await _invoke({'@type': 'getChat', 'chat_id': id});
            chat = TgChat.fromJson(j);
            _chats[id] = chat;
          } catch (_) {}
        }
        if (chat != null) ensureChatPhoto(chat);
        if (chat != null && chat.isChannel && chat.order == 0) out.add(chat);
      }
      return out;
    } catch (_) {
      return const [];
    }
  }

  /// Popular discovery posts: latest posts from recommended channels,
  /// sorted by view count. Empty when TDLib has no recommendations.
  Future<List<TgFeedItem>> discoveryPosts({int maxItems = 30}) async {
    final recs = await recommendedChannels();
    if (recs.isEmpty) return const [];
    final items = <TgFeedItem>[];
    for (var i = 0; i < recs.length; i += 6) {
      final batch = recs.skip(i).take(6);
      final results = await Future.wait(
        batch.map((channel) async {
          try {
            final history = await chatHistory(channel.id, limit: 4);
            return history
                .where((m) => m.preview.isNotEmpty || m.photoFileId != null)
                .map((m) => TgFeedItem(channel: channel, message: m))
                .toList();
          } catch (_) {
            return const <TgFeedItem>[];
          }
        }),
      );
      for (final r in results) {
        items.addAll(r);
      }
    }
    items.sort((a, b) => b.message.viewCount.compareTo(a.message.viewCount));
    return items.take(maxItems).toList(growable: false);
  }

  /// Discussion-group message for a channel post (comments thread root).
  Future<TgMessage?> discussionMessage(int chatId, int messageId) async {
    try {
      final res = await _invoke({
        '@type': 'getDiscussionMessage',
        'chat_id': chatId,
        'message_id': messageId,
      });
      return TgMessage.fromJson(res);
    } catch (_) {
      return null;
    }
  }

  /// Comments on a channel post via its discussion group thread.
  Future<List<TgMessage>> postComments(int chatId, int messageId) async {
    final root = await discussionMessage(chatId, messageId);
    if (root == null) return const [];
    try {
      final res = await _invoke({
        '@type': 'getMessageThreadHistory',
        'chat_id': root.chatId,
        'message_id': root.id,
        'from_message_id': 0,
        'offset': 0,
        'limit': 100,
      });
      final list = res['messages'];
      if (list is! List) return const [];
      final msgs = list
          .map(_map)
          .whereType<TgJson>()
          .map(TgMessage.fromJson)
          .where((m) => m.id != root.id)
          .toList()
        ..sort((a, b) => a.id.compareTo(b.id));
      for (final m in msgs) {
        if (m.senderUserId != 0 && userById(m.senderUserId) == null) {
          unawaited(ensureUser(m.senderUserId));
        }
      }
      return msgs;
    } catch (_) {
      return const [];
    }
  }

  /// Post a comment on a channel post (reply in discussion group).
  Future<void> postComment(int chatId, int messageId, String text) async {
    final root = await discussionMessage(chatId, messageId);
    if (root == null) {
      throw const TgException(404, 'DISCUSSION_NOT_FOUND');
    }
    await _invoke({
      '@type': 'sendMessage',
      'chat_id': root.chatId,
      'reply_to': {
        '@type': 'inputMessageReplyToMessage',
        'message_id': root.id,
      },
      'input_message_content': {
        '@type': 'inputMessageText',
        'text': _formatted(text),
        'clear_draft': true,
      },
    });
  }


  // --- Admin / birthday / misc parity ---

  Future<int?> supergroupIdOf(int chatId) async {
    final chat = _chats[chatId];
    if (chat == null) return null;
    try {
      final res = await _invoke({'@type': 'getChat', 'chat_id': chatId});
      final type = _map(res['type']);
      if (type?['@type'] == 'chatTypeSupergroup') {
        return _int(type?['supergroup_id']);
      }
    } catch (_) {}
    return null;
  }

  Future<Map<String, dynamic>?> supergroupFullInfo(int chatId) async {
    final sgId = await supergroupIdOf(chatId);
    if (sgId == null) return null;
    try {
      return await _invoke({
        '@type': 'getSupergroupFullInfo',
        'supergroup_id': sgId,
      });
    } catch (_) {
      return null;
    }
  }

  Future<void> toggleSignMessages(int chatId, bool sign) async {
    final sgId = await supergroupIdOf(chatId);
    if (sgId == null) throw const TgException(400, 'NOT_SUPERGROUP');
    await _invoke({
      '@type': 'toggleSupergroupSignMessages',
      'supergroup_id': sgId,
      'sign_messages': sign,
    });
  }

  Future<void> toggleProtectContent(int chatId, bool protect) async {
    await _invoke({
      '@type': 'toggleChatHasProtectedContent',
      'chat_id': chatId,
      'has_protected_content': protect,
    });
  }

  Future<void> toggleJoinByRequest(int chatId, bool joinByRequest) async {
    final sgId = await supergroupIdOf(chatId);
    if (sgId == null) throw const TgException(400, 'NOT_SUPERGROUP');
    await _invoke({
      '@type': 'toggleSupergroupJoinByRequest',
      'supergroup_id': sgId,
      'join_by_request': joinByRequest,
    });
  }

  Future<void> toggleJoinToSend(int chatId, bool joinToSend) async {
    final sgId = await supergroupIdOf(chatId);
    if (sgId == null) throw const TgException(400, 'NOT_SUPERGROUP');
    await _invoke({
      '@type': 'toggleSupergroupJoinToSendMessages',
      'supergroup_id': sgId,
      'join_to_send_messages': joinToSend,
    });
  }

  Future<List<TgJson>> chatJoinRequests(int chatId) async {
    try {
      final res = await _invoke({
        '@type': 'getChatJoinRequests',
        'chat_id': chatId,
        'invite_link': '',
        'query': '',
        'offset_request': null,
        'limit': 50,
      });
      final list = res['requests'];
      if (list is! List) return const [];
      return list.map(_map).whereType<TgJson>().toList();
    } catch (_) {
      return const [];
    }
  }

  Future<void> processJoinRequest(
    int chatId,
    int userId,
    bool approve,
  ) async {
    await _invoke({
      '@type': 'processChatJoinRequest',
      'chat_id': chatId,
      'user_id': userId,
      'approve': approve,
    });
  }

  Future<List<TgJson>> chatEventLog(int chatId) async {
    try {
      final res = await _invoke({
        '@type': 'getChatEventLog',
        'chat_id': chatId,
        'query': '',
        'from_event_id': 0,
        'limit': 50,
        'filters': null,
        'user_ids': [],
      });
      final list = res['events'];
      if (list is! List) return const [];
      return list.map(_map).whereType<TgJson>().toList();
    } catch (_) {
      return const [];
    }
  }

  Future<List<TgUser>> chatMembers(int chatId) async {
    final sgId = await supergroupIdOf(chatId);
    if (sgId == null) return const [];
    try {
      final res = await _invoke({
        '@type': 'getSupergroupMembers',
        'supergroup_id': sgId,
        'filter': {'@type': 'supergroupMembersFilterRecent'},
        'offset': 0,
        'limit': 100,
      });
      final list = res['members'];
      final users = <TgUser>[];
      if (list is List) {
        for (final m in list) {
          final mm = _map(m);
          final memberId = _map(mm?['member_id']);
          if (memberId?['@type'] == 'messageSenderUser') {
            final u = await ensureUser(_int(memberId?['user_id']));
            if (u != null) users.add(u);
          }
        }
      }
      return users;
    } catch (_) {
      return const [];
    }
  }

  Future<String?> createInviteLink(int chatId) async {
    try {
      final res = await _invoke({
        '@type': 'createChatInviteLink',
        'chat_id': chatId,
        'name': '',
        'expiration_date': 0,
        'member_limit': 0,
        'creates_join_request': false,
      });
      return _str(res['invite_link']);
    } catch (_) {
      return null;
    }
  }

  Future<({String bio, bool isBlocked, int commonGroups})> userFullInfo(
    int userId,
  ) async {
    try {
      final res = await _invoke({'@type': 'getUserFullInfo', 'user_id': userId});
      return (
        bio: _str(_map(res['bio'])?['text']),
        isBlocked: res['is_blocked'] == true,
        commonGroups: _int(res['group_in_common_count']),
      );
    } catch (_) {
      return (bio: '', isBlocked: false, commonGroups: 0);
    }
  }

  Future<void> toggleBlockUser(int userId, bool block) async {
    await _invoke({
      '@type': 'toggleMessageSenderIsBlocked',
      'sender_id': {'@type': 'messageSenderUser', 'user_id': userId},
      'is_blocked': block,
    });
  }

  Future<void> reportChat(int chatId) async {
    await _invoke({
      '@type': 'reportChat',
      'chat_id': chatId,
      'message_ids': <int>[],
      'reason': {'@type': 'reportReasonSpam'},
      'text': '',
    });
  }

  Future<void> setSlowMode(int chatId, int seconds) async {
    final sgId = await supergroupIdOf(chatId);
    if (sgId == null) throw const TgException(400, 'NOT_SUPERGROUP');
    await _invoke({
      '@type': 'setChatSlowModeDelay',
      'chat_id': chatId,
      'slow_mode_delay': seconds,
    });
  }

  Future<({int day, int month, int year})?> myBirthdate() async {
    try {
      final res = await _invoke({
        '@type': 'getUserFullInfo',
        'user_id': me?.id ?? 0,
      });
      final bd = _map(res['birthdate']);
      if (bd == null) return null;
      return (
        day: _int(bd['day']),
        month: _int(bd['month']),
        year: _int(bd['year']),
      );
    } catch (_) {
      return null;
    }
  }

  Future<void> setMyBirthdate(int day, int month, int year) async {
    await _invoke({
      '@type': 'setBirthdate',
      'birthdate': {
        '@type': 'birthdate',
        'day': day,
        'month': month,
        'year': year,
      },
    });
  }

  Future<void> clearMyBirthdate() async {
    await _invoke({'@type': 'setBirthdate', 'birthdate': null});
  }

  Future<String?> translateMessage(
    int chatId,
    int messageId,
    String toLanguage,
  ) async {
    try {
      final res = await _invoke({
        '@type': 'translateMessageText',
        'chat_id': chatId,
        'message_id': messageId,
        'to_language_code': toLanguage,
      });
      return _str(res['text']);
    } catch (_) {
      return null;
    }
  }

  Future<void> answerCallback(int chatId, int messageId, String data) async {
    await _invoke({
      '@type': 'getCallbackQueryAnswer',
      'chat_id': chatId,
      'message_id': messageId,
      'payload': {
        '@type': 'callbackQueryPayloadData',
        'data': data,
      },
    });
  }

  Future<void> sendSilentText(int chatId, String text) async {
    await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'options': {
        '@type': 'messageSendOptions',
        'disable_notification': true,
        'from_background': false,
        'protect_content': false,
        'scheduling_state': null,
      },
      'input_message_content': {
        '@type': 'inputMessageText',
        'text': _formatted(text),
        'clear_draft': true,
      },
    });
  }

  Future<void> sendWhenOnlineText(int chatId, String text) async {
    await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'options': {
        '@type': 'messageSendOptions',
        'disable_notification': false,
        'from_background': false,
        'protect_content': false,
        'scheduling_state': {
          '@type': 'messageSchedulingStateSendWhenOnline',
        },
      },
      'input_message_content': {
        '@type': 'inputMessageText',
        'text': _formatted(text),
        'clear_draft': true,
      },
    });
  }

  Future<void> sendQuiz(
    int chatId, {
    required String question,
    required List<String> options,
    required int correctOptionId,
  }) async {
    await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'input_message_content': {
        '@type': 'inputMessagePoll',
        'question': _formatted(question),
        'options': options.map(_formatted).toList(),
        'is_anonymous': true,
        'type': {
          '@type': 'pollTypeQuiz',
          'correct_option_id': correctOptionId,
          'explanation': _formatted(''),
        },
        'open_period': 0,
        'close_date': 0,
        'is_closed': false,
      },
    });
  }

  Future<void> sendLiveLocation(
    int chatId,
    double latitude,
    double longitude,
  ) async {
    await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'input_message_content': {
        '@type': 'inputMessageLocation',
        'location': {
          '@type': 'location',
          'latitude': latitude,
          'longitude': longitude,
          'horizontal_accuracy': 0.0,
        },
        'live_period': 900,
        'heading': 0,
        'proximity_alert_radius': 0,
      },
    });
  }

  Future<void> sendPhotoAlbum(int chatId, List<String> paths) async {
    await _invoke({
      '@type': 'sendMessageAlbum',
      'chat_id': chatId,
      'input_message_contents': paths
          .map(
            (p) => {
              '@type': 'inputMessagePhoto',
              'photo': {'@type': 'inputFileLocal', 'path': p},
              'caption': _formatted(''),
              'show_caption_above_media': false,
              'self_destruct_type': null,
              'has_spoiler': false,
            },
          )
          .toList(),
    });
  }

  Future<void> createFolder(String title, List<int> chatIds) async {
    await _invoke({
      '@type': 'createChatFolder',
      'folder': {
        '@type': 'chatFolder',
        'name': {
          '@type': 'chatFolderName',
          'text': _formatted(title),
          'animate_custom_emoji': false,
        },
        'icon': null,
        'color_id': -1,
        'is_shareable': false,
        'pinned_chat_ids': [],
        'included_chat_ids': chatIds,
        'excluded_chat_ids': [],
        'exclude_muted': false,
        'exclude_read': false,
        'exclude_archived': false,
        'include_contacts': false,
        'include_non_contacts': false,
        'include_bots': false,
        'include_groups': false,
        'include_channels': false,
      },
    });
    await loadFolders();
  }

  Future<void> setStoryReaction(
    int posterChatId,
    int storyId,
    String emoji,
  ) async {
    await _invoke({
      '@type': 'setStoryReaction',
      'story_poster_chat_id': posterChatId,
      'story_id': storyId,
      'reaction_type': {'@type': 'reactionTypeEmoji', 'emoji': emoji},
      'update_recent_reactions': true,
    });
  }

  Future<int> starBalance() async {
    try {
      final res = await _invoke({
        '@type': 'getStarTransactions',
        'subscription_id': '',
        'offset': '',
        'limit': 1,
      });
      return _int(res['star_count']);
    } catch (_) {
      return 0;
    }
  }

  Future<int> storageSizeBytes() async {
    try {
      final res = await _invoke({'@type': 'getStorageStatisticsFast'});
      return _int(res['files_size']);
    } catch (_) {
      return 0;
    }
  }

  Future<void> optimizeStorage() async {
    await _invoke({
      '@type': 'optimizeStorage',
      'size': 0,
      'ttl': 0,
      'count': 0,
      'immunity_delay': 0,
      'file_types': [],
      'chat_ids': [],
      'exclude_chat_ids': [],
      'return_deleted_file_statistics': false,
      'chat_limit': 0,
    });
  }

  Future<void> addMtprotoProxy(
    String server,
    int port,
    String secret,
  ) async {
    await _invoke({
      '@type': 'addProxy',
      'proxy': {
        '@type': 'proxy',
        'server': server,
        'port': port,
        'type': {'@type': 'proxyTypeMtproto', 'secret': secret},
      },
      'enable': true,
      'comment': 'X Chat',
    });
  }

  Future<void> setGlobalAutoDelete(int seconds) async {
    await _invoke({
      '@type': 'setMessageAutoDeleteTime',
      'message_auto_delete_time': {
        '@type': 'messageAutoDeleteTime',
        'time': seconds,
      },
    });
  }



  Future<List<TgJson>> availableMessageEffects() async {
    try {
      final res = await _invoke({'@type': 'getAvailableMessageEffects'});
      final list = res['effects'];
      if (list is! List) return const [];
      return list.map(_map).whereType<TgJson>().toList();
    } catch (_) {
      return const [];
    }
  }

  Future<void> sendTextWithEffect(int chatId, String text, int effectId) async {
    await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'options': {
        '@type': 'messageSendOptions',
        'disable_notification': false,
        'from_background': false,
        'protect_content': false,
        'scheduling_state': null,
        'effect_id': effectId,
      },
      'input_message_content': {
        '@type': 'inputMessageText',
        'text': _formatted(text),
        'clear_draft': true,
      },
    });
  }

  Future<List<TgChat>> groupsInCommon(int userId) async {
    try {
      final res = await _invoke({
        '@type': 'getGroupsInCommon',
        'user_id': userId,
        'offset_chat_id': 0,
        'limit': 50,
      });
      final ids = (res['chat_ids'] as List? ?? const []).map(_int).toList();
      final out = <TgChat>[];
      for (final id in ids) {
        var chat = _chats[id];
        if (chat == null) {
          try {
            final j = await _invoke({'@type': 'getChat', 'chat_id': id});
            chat = TgChat.fromJson(j);
            _chats[id] = chat;
          } catch (_) {}
        }
        if (chat != null) { ensureChatPhoto(chat); out.add(chat); }
      }
      return out;
    } catch (_) {
      return const [];
    }
  }

  /// Shared media in a chat: filter photo|video|document|audio|voice|link
  Future<List<TgMessage>> sharedMedia(int chatId, String kind) async {
    final filter = switch (kind) {
      'photo' => 'searchMessagesFilterPhoto',
      'video' => 'searchMessagesFilterVideo',
      'document' => 'searchMessagesFilterDocument',
      'audio' => 'searchMessagesFilterAudio',
      'voice' => 'searchMessagesFilterVoiceNote',
      'link' => 'searchMessagesFilterUrl',
      _ => 'searchMessagesFilterPhotoAndVideo',
    };
    try {
      final res = await _invoke({
        '@type': 'searchChatMessages',
        'chat_id': chatId,
        'query': '',
        'sender_id': null,
        'from_message_id': 0,
        'offset': 0,
        'limit': 60,
        'filter': {'@type': filter},
        'message_thread_id': 0,
      });
      final list = res['messages'];
      if (list is! List) return const [];
      return list
          .map(_map)
          .whereType<TgJson>()
          .map(TgMessage.fromJson)
          .toList();
    } catch (_) {
      return const [];
    }
  }

  Future<void> setAutoDownload({
    required bool photos,
    required bool videos,
    required bool files,
  }) async {
    Map<String, dynamic> settings(bool p, bool v, bool f) => {
      '@type': 'autoDownloadSettings',
      'is_auto_download_enabled': true,
      'max_photo_file_size': p ? 10485760 : 0,
      'max_video_file_size': v ? 20971520 : 0,
      'max_other_file_size': f ? 10485760 : 0,
      'video_upload_bitrate': 0,
      'preload_large_videos': false,
      'preload_next_audio': false,
      'use_less_data_for_calls': false,
    };
    await _invoke({
      '@type': 'setAutoDownloadSettings',
      'settings': settings(photos, videos, files),
      'type': {'@type': 'networkTypeMobile'},
    });
    // Same user toggles on every network: group/channel media never
    // auto-downloads unless the user explicitly turned it on.
    for (final net in ['networkTypeWiFi', 'networkTypeMobileRoaming', 'networkTypeOther']) {
      await _invoke({
        '@type': 'setAutoDownloadSettings',
        'settings': settings(photos, videos, files),
        'type': {'@type': net},
      });
    }
  }

  Future<void> sendViewOncePhoto(int chatId, String path, int ttlSeconds) async {
    await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'input_message_content': {
        '@type': 'inputMessagePhoto',
        'photo': {'@type': 'inputFileLocal', 'path': path},
        'caption': _formatted(''),
        'show_caption_above_media': false,
        'self_destruct_type': ttlSeconds <= 0
            ? {'@type': 'messageSelfDestructTypeImmediately'}
            : {
                '@type': 'messageSelfDestructTypeTimer',
                'self_destruct_time': ttlSeconds,
              },
        'has_spoiler': false,
      },
    });
  }

  Future<void> sendVideoNote(int chatId, String path, int duration) async {
    await _invoke({
      '@type': 'sendMessage',
      'chat_id': chatId,
      'input_message_content': {
        '@type': 'inputMessageVideoNote',
        'video_note': {'@type': 'inputFileLocal', 'path': path},
        'duration': duration,
        'length': 384,
        'self_destruct_type': null,
      },
    });
  }


  @override
  void dispose() {
    _updatesSub?.cancel();
    _newMessages.close();
    _messageEvents.close();
    super.dispose();
  }
}
