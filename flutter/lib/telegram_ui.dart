import 'dart:async';
import 'dart:io';
import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import 'config.dart';
import 'admin_tg.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'media.dart';
import 'store.dart';
import 'telegram.dart';
import 'theme.dart';

// UI mirrors the X Chat webapp (xchat-mm): neutral palette, frosted glass
// header/search/composer pills, dialog rows (68px, hairline inset 76px),
// bubbles (radius 20, tail corner 7, out = graphite #55555b), folder tabs,
// floating pill bottom nav (in main.dart).

Color _bubbleOut(BuildContext context) {
  // Webapp --bubble-out per accent; graphite default.
  return const Color(0xFF55555B);
}

Color _chatBg(BuildContext context) {
  final dark = Theme.of(context).brightness == Brightness.dark;
  return switch (Store.wallpaper) {
    'sand' => dark ? const Color(0xFF1C1A16) : const Color(0xFFF3EDE2),
    'sage' => dark ? const Color(0xFF141A16) : const Color(0xFFE6EFE8),
    'slate' => dark ? const Color(0xFF12161C) : const Color(0xFFE4EAF2),
    'rose' => dark ? const Color(0xFF1C1418) : const Color(0xFFF6E8EC),
    _ => dark ? const Color(0xFF0A0A0C) : const Color(0xFFECECF1),
  };
}

Color _bubbleIn(BuildContext context) =>
    Theme.of(context).brightness == Brightness.dark
    ? const Color(0xFF26262A)
    : Colors.white;

String _fmtTime(DateTime dt) {
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime(dt.year, dt.month, dt.day);
  String two(int n) => n.toString().padLeft(2, '0');
  if (day == today) return '${two(dt.hour)}:${two(dt.minute)}';
  if (day == today.subtract(const Duration(days: 1))) return 'မနေ့က';
  if (now.difference(dt).inDays < 7) {
    const days = [
      'တနင်္လာ',
      'အင်္ဂါ',
      'ဗုဒ္ဓဟူး',
      'ကြာသပတေး',
      'သောကြာ',
      'စနေ',
      'တနင်္ဂနွေ',
    ];
    return days[dt.weekday - 1];
  }
  return '${two(dt.day)}/${two(dt.month)}/${dt.year % 100}';
}

class TgAvatar extends StatelessWidget {
  final String name;
  final String? photoPath;
  final Uint8List? miniThumb;
  final double size;
  final bool online;
  const TgAvatar({
    super.key,
    required this.name,
    this.photoPath,
    this.miniThumb,
    this.size = 48,
    this.online = false,
  });

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final initial = name.trim().isEmpty ? '?' : name.trim().characters.first;
    Widget inner;
    if (photoPath != null && photoPath!.isNotEmpty) {
      inner = Image.file(
        File(photoPath!),
        width: size,
        height: size,
        fit: BoxFit.cover,
        errorBuilder: (_, __, ___) => _initial(initial, scheme),
      );
    } else if (miniThumb != null) {
      inner = Image.memory(
        miniThumb!,
        width: size,
        height: size,
        fit: BoxFit.cover,
        errorBuilder: (_, __, ___) => _initial(initial, scheme),
      );
    } else {
      inner = _initial(initial, scheme);
    }
    return Stack(
      clipBehavior: Clip.none,
      children: [
        ClipOval(
          child: Container(
            width: size,
            height: size,
            color: scheme.surfaceContainerHighest,
            alignment: Alignment.center,
            child: inner,
          ),
        ),
        if (online)
          Positioned(
            right: 0,
            bottom: 1,
            child: Container(
              width: 13,
              height: 13,
              decoration: BoxDecoration(
                color: const Color(0xFF30D158),
                shape: BoxShape.circle,
                border: Border.all(
                  color: Theme.of(context).scaffoldBackgroundColor,
                  width: 2.5,
                ),
              ),
            ),
          ),
      ],
    );
  }

  Widget _initial(String initial, ColorScheme scheme) => Text(
    initial,
    style: TextStyle(fontSize: size * 0.4, fontWeight: FontWeight.w600),
  );
}

// ---------------------------------------------------------------------------
// Chats tab
// ---------------------------------------------------------------------------
class TelegramChatsTab extends StatefulWidget {
  final TelegramService telegram;
  final RemoteConfig config;
  const TelegramChatsTab({
    super.key,
    required this.telegram,
    required this.config,
  });

  @override
  State<TelegramChatsTab> createState() => _TelegramChatsTabState();
}

class _TelegramChatsTabState extends State<TelegramChatsTab> {
  String _filter = 'အားလုံး';
  int _folderId = 0; // 0 = not a folder filter
  String _query = '';
  List<TgMessage> _searchHits = const [];
  Timer? _searchDebounce;
  static const _filters = ['အားလုံး', 'ပုဂ္ဂိုလ်ရေး', 'အုပ်စု', 'ချန်နယ်', 'သိမ်းထား'];

  TelegramService get tg => widget.telegram;

  @override
  void dispose() {
    _searchDebounce?.cancel();
    super.dispose();
  }

  void _onQuery(String v) {
    setState(() => _query = v.trim());
    _searchDebounce?.cancel();
    if (_query.length < 2) {
      setState(() => _searchHits = const []);
      return;
    }
    _searchDebounce = Timer(const Duration(milliseconds: 450), () async {
      final hits = await tg.searchMessagesGlobal(_query);
      if (mounted) setState(() => _searchHits = hits);
    });
  }

  void _createFolder(BuildContext context) {
    final name = TextEditingController();
    final selected = <int>{};
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => SafeArea(
          child: SizedBox(
            height: MediaQuery.of(ctx).size.height * 0.75,
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                  child: TextField(
                    controller: name,
                    decoration: const InputDecoration(
                      labelText: 'Folder နာမည်',
                      border: OutlineInputBorder(),
                    ),
                  ),
                ),
                Expanded(
                  child: ListView.builder(
                    itemCount: tg.chats.length,
                    itemBuilder: (c, i) {
                      final chat = tg.chats[i];
                      return CheckboxListTile(
                        value: selected.contains(chat.id),
                        onChanged: (v) => setSheet(() {
                          if (v == true) {
                            selected.add(chat.id);
                          } else {
                            selected.remove(chat.id);
                          }
                        }),
                        secondary: TgAvatar(
                          name: chat.title,
                          photoPath: chat.photoPath,
                          miniThumb: chat.miniThumb,
                          size: 40,
                        ),
                        title: Text(
                          chat.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      );
                    },
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: () async {
                        if (name.text.trim().isEmpty) return;
                        Navigator.pop(ctx);
                        try {
                          await tg.createFolder(
                            name.text.trim(),
                            selected.toList(),
                          );
                        } catch (e) {
                          if (mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: Text(
                                  e is TgException ? e.burmese : '$e',
                                ),
                              ),
                            );
                          }
                        }
                      },
                      child: const Text('Folder ဖန်တီးမယ်'),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  List<TgChat> get _visible {
    var list = _filter == 'သိမ်းထား' ? tg.archivedChats : tg.chats;
    if (_folderId != 0) {
      list = list.where((c) => c.folderIds.contains(_folderId)).toList();
    } else {
      list = switch (_filter) {
        'ပုဂ္ဂိုလ်ရေး' => list.where((c) => c.isPrivate).toList(),
        'အုပ်စု' => list.where((c) => c.isGroup).toList(),
        'ချန်နယ်' => list.where((c) => c.isChannel).toList(),
        _ => list,
      };
    }
    if (_query.isNotEmpty) {
      final q = _query.toLowerCase();
      list = list.where((c) => c.title.toLowerCase().contains(q)).toList();
    } else if (_filter == 'အားလုံး' && _folderId == 0) {
      // @xsitemm already pinned at top; no duplicate row below.
      list = list.where((c) => c.id != tg.xsiteChatId).toList();
    }
    return list;
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: tg,
      builder: (context, _) {
        if (!tg.isReady) {
          return Column(
            children: [
              const FrostedHeader(title: 'X Chat'),
              Expanded(child: TelegramAuthView(telegram: tg)),
            ],
          );
        }
        final theme = Theme.of(context);
        final chats = _visible;
        return Column(
          children: [
            FrostedHeader(
              title: 'X Chat',
              actions: [
                if (tg.connectionState == 'connectionStateConnecting' ||
                    tg.connectionState == 'connectionStateUpdating')
                  const Padding(
                    padding: EdgeInsets.only(right: 4),
                    child: SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
                  ),
                IconButton(
                  icon: const Icon(Icons.more_vert, size: 22),
                  tooltip: 'နောက်ထပ်',
                  onPressed: () => _showMenu(context),
                ),
              ],
              bottom: Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                    child: TextField(
                      onChanged: _onQuery,
                      decoration: const InputDecoration(
                        hintText: 'ရှာမယ်',
                        prefixIcon: Icon(Icons.search, size: 20),
                        isDense: true,
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.all(Radius.circular(999)),
                          borderSide: BorderSide.none,
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.all(Radius.circular(999)),
                          borderSide: BorderSide.none,
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.all(Radius.circular(999)),
                          borderSide: BorderSide.none,
                        ),
                      ),
                    ),
                  ),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
                    child: Row(
                      children: [
                        for (final label in _filters)
                          Padding(
                            padding: const EdgeInsets.only(right: 8),
                            child: _FolderTab(
                              label: label,
                              active: _folderId == 0 && _filter == label,
                              onTap: () => setState(() {
                                _filter = label;
                                _folderId = 0;
                                if (label == 'သိမ်းထား') tg.loadArchivedChats();
                              }),
                            ),
                          ),
                        Padding(
                          padding: const EdgeInsets.only(right: 8),
                          child: _FolderTab(
                            label: '+ Folder',
                            active: false,
                            onTap: () => _createFolder(context),
                          ),
                        ),
                        for (final folder in tg.folders)
                          Padding(
                            padding: const EdgeInsets.only(right: 8),
                            child: _FolderTab(
                              label: folder.title,
                              active: _folderId == folder.id,
                              onTap: () =>
                                  setState(() => _folderId = folder.id),
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            if (widget.config.announcement.isNotEmpty)
              Container(
                width: double.infinity,
                margin: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: theme.colorScheme.surfaceContainerHighest,
                  borderRadius: BorderRadius.circular(16),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Icon(Icons.campaign_outlined, size: 21),
                    const SizedBox(width: 10),
                    Expanded(child: Text(widget.config.announcement)),
                  ],
                ),
              ),
            if (_query.isEmpty) _StoriesRow(telegram: tg),
            if (_query.isEmpty && _filter == 'အားလုံး' && _folderId == 0)
              _PinnedTopRows(telegram: tg),
            Expanded(
              child: _query.isNotEmpty && _searchHits.isNotEmpty
                  ? ListView(
                      padding: const EdgeInsets.only(bottom: 168),
                      children: [
                        for (final chat in chats)
                          _ChatRow(telegram: tg, chat: chat, showDivider: true),
                        const Padding(
                          padding: EdgeInsets.fromLTRB(16, 16, 16, 6),
                          child: Text(
                            'မက်ဆေ့ချ်များ',
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        for (final hit in _searchHits)
                          if (tg.chatById(hit.chatId) != null)
                            ListTile(
                              leading: TgAvatar(
                                name: tg.chatById(hit.chatId)!.title,
                                photoPath: tg.chatById(hit.chatId)!.photoPath,
                                miniThumb: tg.chatById(hit.chatId)!.miniThumb,
                                size: 40,
                              ),
                              title: Text(
                                tg.chatById(hit.chatId)!.title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                              subtitle: Text(
                                hit.preview,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                              trailing: Text(_fmtTime(hit.dateTime)),
                              onTap: () => Navigator.of(context).push(
                                MaterialPageRoute<void>(
                                  builder: (_) => TelegramChatScreen(
                                    telegram: tg,
                                    chat: tg.chatById(hit.chatId)!,
                                  ),
                                ),
                              ),
                            ),
                      ],
                    )
                  : tg.chatsLoading && chats.isEmpty
                  ? const Center(child: CircularProgressIndicator())
                  : chats.isEmpty
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(32, 24, 32, 96),
                        child: Text(
                          _query.isNotEmpty
                              ? '"$_query" နဲ့ ကိုက်တဲ့ chat မတွေ့ပါ'
                              : 'Chat မရှိသေးပါ',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: tg.loadChats,
                      child: ListView.builder(
                        padding: const EdgeInsets.only(bottom: 168),
                        itemCount: chats.length,
                        itemBuilder: (context, i) => _ChatRow(
                          telegram: tg,
                          chat: chats[i],
                          showDivider: i > 0,
                        ),
                      ),
                    ),
            ),
          ],
        );
      },
    );
  }

  void _showMenu(BuildContext context) {
    showModalBottomSheet<void>(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (tg.me != null)
              ListTile(
                leading: TgAvatar(
                  name: tg.me!.displayName,
                  photoPath: tg.me!.photoPath,
                  miniThumb: tg.me!.miniThumb,
                ),
                title: Text(tg.me!.displayName),
                subtitle: Text(
                  tg.me!.username.isNotEmpty
                      ? '@${tg.me!.username}'
                      : tg.me!.phoneNumber,
                ),
              ),
            ListTile(
              leading: const Icon(Icons.refresh, size: 21),
              title: const Text('Chat စာရင်း ပြန်တင်မယ်'),
              onTap: () {
                Navigator.pop(ctx);
                tg.loadChats();
              },
            ),
            ListTile(
              leading: const Icon(
                Icons.logout,
                size: 21,
                color: XColors.danger,
              ),
              title: const Text(
                'Telegram က ထွက်မယ်',
                style: TextStyle(color: XColors.danger),
              ),
              onTap: () async {
                Navigator.pop(ctx);
                final ok = await showDialog<bool>(
                  context: context,
                  builder: (d) => AlertDialog(
                    title: const Text('ထွက်မှာ သေချာလား?'),
                    content: const Text(
                      'Telegram account ကနေ ထွက်သွားပါမယ်။ ပြန်ဝင်ဖို့ ဖုန်းနံပါတ်နဲ့ ကုဒ် လိုပါမယ်။',
                    ),
                    actions: [
                      TextButton(
                        onPressed: () => Navigator.pop(d, false),
                        child: const Text('မထွက်တော့ဘူး'),
                      ),
                      FilledButton(
                        onPressed: () => Navigator.pop(d, true),
                        child: const Text('ထွက်မယ်'),
                      ),
                    ],
                  ),
                );
                if (ok == true) {
                  try {
                    await tg.logOut();
                  } catch (e) {
                    if (context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          content: Text(e is TgException ? e.burmese : '$e'),
                        ),
                      );
                    }
                  }
                }
              },
            ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
  }
}

class _FolderTab extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;
  const _FolderTab({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return InkWell(
      borderRadius: BorderRadius.circular(999),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
        decoration: BoxDecoration(
          color: active
              ? theme.colorScheme.onSurface
              : theme.colorScheme.surfaceContainerHighest,
          borderRadius: BorderRadius.circular(999),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 13.5,
            fontWeight: FontWeight.w600,
            height: 1.45,
            color: active
                ? theme.scaffoldBackgroundColor
                : theme.colorScheme.onSurfaceVariant,
          ),
        ),
      ),
    );
  }
}

class _ChatRow extends StatelessWidget {
  final TelegramService telegram;
  final TgChat chat;
  final bool showDivider;
  const _ChatRow({
    required this.telegram,
    required this.chat,
    required this.showDivider,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final last = chat.lastMessage;
    final unread = chat.unreadCount > 0;
    String preview = last?.preview ?? '';
    if (last != null && last.isOutgoing && preview.isNotEmpty) {
      preview = 'ကိုယ်: $preview';
    }
    if (chat.draftText.isNotEmpty) {
      preview = 'Draft: ${chat.draftText}';
    }
    final typing = telegram.typingByChat[chat.id];
    if (typing != null) {
      preview = switch (typing) {
        'chatActionRecordingVoiceNote' => 'အသံ သွင်းနေတယ်…',
        'chatActionUploadingPhoto' => 'ဓာတ်ပုံ ပို့နေတယ်…',
        'chatActionUploadingVideo' => 'ဗီဒီယို ပို့နေတယ်…',
        'chatActionUploadingDocument' => 'ဖိုင် ပို့နေတယ်…',
        _ => 'စာရိုက်နေတယ်…',
      };
    }
    return InkWell(
      onLongPress: () => _showChatActions(context, telegram, chat),
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => TelegramChatScreen(telegram: telegram, chat: chat),
        ),
      ),
      child: Container(
        constraints: const BoxConstraints(minHeight: 68),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
        decoration: showDivider
            ? BoxDecoration(
                border: Border(
                  top: BorderSide(color: theme.colorScheme.outline),
                ),
              )
            : null,
        margin: showDivider ? const EdgeInsets.only(left: 0) : null,
        child: Row(
          children: [
            GestureDetector(
              onTap: () => openTgProfile(context, telegram, chat: chat),
              child: TgAvatar(
                name: chat.title,
                photoPath: chat.photoPath,
                miniThumb: chat.miniThumb,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Row(
                    children: [
                      if (chat.isPinned) ...[
                        Icon(
                          Icons.push_pin_outlined,
                          size: 14,
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                        const SizedBox(width: 4),
                      ],
                      if (chat.isMuted) ...[
                        Icon(
                          Icons.notifications_off_outlined,
                          size: 14,
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                        const SizedBox(width: 4),
                      ],
                      Expanded(
                        child: Text(
                          chat.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 16,
                            height: 1.5,
                            fontWeight: unread
                                ? FontWeight.w700
                                : FontWeight.w600,
                          ),
                        ),
                      ),
                      if (last != null)
                        Text(
                          _fmtTime(last.dateTime),
                          style: TextStyle(
                            fontSize: 12.5,
                            color: unread
                                ? theme.colorScheme.primary
                                : theme.colorScheme.onSurfaceVariant,
                            fontWeight: unread
                                ? FontWeight.w600
                                : FontWeight.w400,
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          preview,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 14,
                            height: 1.55,
                            color: unread
                                ? theme.colorScheme.onSurface
                                : theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ),
                      if (unread) ...[
                        const SizedBox(width: 8),
                        Container(
                          constraints: const BoxConstraints(minWidth: 22),
                          height: 22,
                          padding: const EdgeInsets.symmetric(horizontal: 7),
                          decoration: BoxDecoration(
                            color: theme.colorScheme.primary,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          alignment: Alignment.center,
                          child: Text(
                            chat.unreadCount > 99
                                ? '99+'
                                : '${chat.unreadCount}',
                            style: TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w700,
                              color: theme.colorScheme.onPrimary,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Auth (phone -> code -> 2FA / registration), glass card like webapp
// ---------------------------------------------------------------------------
class TelegramAuthView extends StatefulWidget {
  final TelegramService telegram;
  const TelegramAuthView({super.key, required this.telegram});

  @override
  State<TelegramAuthView> createState() => _TelegramAuthViewState();
}

class _TelegramAuthViewState extends State<TelegramAuthView> {
  final _phone = TextEditingController(text: '+95');
  final _code = TextEditingController();
  final _password = TextEditingController();
  final _firstName = TextEditingController();
  final _lastName = TextEditingController();
  bool _busy = false;
  String? _error;
  TgAuthState? _lastState;

  TelegramService get tg => widget.telegram;

  @override
  void dispose() {
    _phone.dispose();
    _code.dispose();
    _password.dispose();
    _firstName.dispose();
    _lastName.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action();
    } catch (e) {
      if (mounted) {
        setState(() => _error = e is TgException ? e.burmese : '$e');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: tg,
      builder: (context, _) {
        if (_lastState != tg.authState) {
          _lastState = tg.authState;
          _error = null;
          _code.clear();
        }
        final theme = Theme.of(context);
        final dark = theme.brightness == Brightness.dark;
        return Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(20, 24, 20, 110),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(28),
              child: BackdropFilter(
                filter: ImageFilter.blur(sigmaX: 24, sigmaY: 24),
                child: Container(
                  constraints: const BoxConstraints(maxWidth: 420),
                  padding: const EdgeInsets.all(24),
                  decoration: BoxDecoration(
                    color: (dark ? XColors.surfaceDark : Colors.white)
                        .withValues(alpha: 0.88),
                    borderRadius: BorderRadius.circular(28),
                    border: Border.all(color: theme.colorScheme.outline),
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Center(
                        child: Container(
                          width: 64,
                          height: 64,
                          decoration: BoxDecoration(
                            color: dark
                                ? Colors.white
                                : const Color(0xFF1C1C1E),
                            borderRadius: BorderRadius.circular(18),
                          ),
                          alignment: Alignment.center,
                          child: Text(
                            'X',
                            style: TextStyle(
                              fontSize: 32,
                              fontWeight: FontWeight.w800,
                              color: dark
                                  ? const Color(0xFF1C1C1E)
                                  : Colors.white,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 16),
                      Text(
                        'X Chat',
                        textAlign: TextAlign.center,
                        style: theme.textTheme.titleLarge,
                      ),
                      Text(
                        'Based on Telegram API',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                      const SizedBox(height: 20),
                      ..._body(context),
                      if (_error != null) ...[
                        const SizedBox(height: 12),
                        Text(
                          _error!,
                          textAlign: TextAlign.center,
                          style: const TextStyle(color: XColors.danger),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );
  }

  List<Widget> _body(BuildContext context) {
    final theme = Theme.of(context);
    switch (tg.authState) {
      case TgAuthState.missingCredentials:
        return [
          const Icon(Icons.key_off_outlined, size: 40),
          const SizedBox(height: 12),
          Text(
            'Telegram api_id / api_hash မထည့်ရသေးပါ',
            textAlign: TextAlign.center,
            style: theme.textTheme.titleMedium,
          ),
          const SizedBox(height: 8),
          Text(
            'ဒီ APK ကို build လုပ်တုန်းက --dart-define=TG_API_ID နဲ့ '
            'TG_API_HASH မပါလာလို့ Telegram chat ချိတ်လို့ မရသေးပါ။ '
            'ဖူးစာ tab ကတော့ အလုပ်လုပ်ပါတယ်။',
            textAlign: TextAlign.center,
            style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
          ),
        ];
      case TgAuthState.idle:
      case TgAuthState.starting:
      case TgAuthState.loggingOut:
        return const [
          Center(child: CircularProgressIndicator()),
          SizedBox(height: 14),
          Text('Telegram ချိတ်ဆက်နေပါတယ်…', textAlign: TextAlign.center),
        ];
      case TgAuthState.error:
      case TgAuthState.closed:
        return [
          const Icon(Icons.error_outline, size: 40, color: XColors.danger),
          const SizedBox(height: 12),
          Text(
            tg.errorMessage ?? 'အမှားဖြစ်သွားပါတယ်',
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 16),
          FilledButton(onPressed: tg.start, child: const Text('ထပ်စမ်းမယ်')),
        ];
      case TgAuthState.waitPhone:
        return [
          Text('ဖုန်းနံပါတ်နဲ့ ဝင်မယ်', style: theme.textTheme.titleMedium),
          const SizedBox(height: 6),
          Text(
            'Telegram account ရဲ့ ဖုန်းနံပါတ်ကို နိုင်ငံကုဒ် အပါအဝင် ရိုက်ပါ။',
            style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
          ),
          const SizedBox(height: 16),
          TextField(
            controller: _phone,
            keyboardType: TextInputType.phone,
            autofillHints: const [AutofillHints.telephoneNumber],
            decoration: const InputDecoration(
              labelText: 'ဖုန်းနံပါတ်',
              hintText: '+959xxxxxxxxx',
            ),
          ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _busy
                ? null
                : () => _run(() => tg.submitPhone(_phone.text)),
            child: Text(_busy ? 'ပို့နေပါတယ်…' : 'ကုဒ် တောင်းမယ်'),
          ),
        ];
      case TgAuthState.waitCode:
        final via = switch (tg.codeType) {
          'authenticationCodeTypeTelegramMessage' =>
            'ကုဒ်ကို တခြား Telegram app ထဲ ပို့ထားပါတယ်။',
          'authenticationCodeTypeSms' => 'ကုဒ်ကို SMS ပို့ထားပါတယ်။',
          'authenticationCodeTypeCall' => 'ဖုန်းခေါ်ပြီး ကုဒ် ပြောပါမယ်။',
          'authenticationCodeTypeFlashCall' =>
            'ဖုန်းခေါ်ဆိုမှု နံပါတ်က ကုဒ်ပါ။',
          'authenticationCodeTypeMissedCall' => 'Missed call နံပါတ်က ကုဒ်ပါ။',
          _ => 'ကုဒ် ပို့ထားပါတယ်။',
        };
        return [
          Text('ကုဒ် ရိုက်ပါ', style: theme.textTheme.titleMedium),
          const SizedBox(height: 6),
          Text(
            '$via\n${tg.codePhoneNumber}',
            style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
          ),
          const SizedBox(height: 16),
          TextField(
            controller: _code,
            keyboardType: TextInputType.number,
            autofillHints: const [AutofillHints.oneTimeCode],
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            decoration: InputDecoration(
              labelText: 'ကုဒ် (${tg.codeLength} လုံး)',
              hintText: '12345',
            ),
            onSubmitted: (_) {
              if (!_busy) _run(() => tg.submitCode(_code.text));
            },
          ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _busy
                ? null
                : () => _run(() => tg.submitCode(_code.text)),
            child: Text(_busy ? 'စစ်နေပါတယ်…' : 'ဝင်မယ်'),
          ),
          TextButton(
            onPressed: _busy ? null : () => _run(tg.resendCode),
            child: const Text('ကုဒ် ထပ်ပို့ပါ'),
          ),
        ];
      case TgAuthState.waitPassword:
        return [
          Text('Two-step verification', style: theme.textTheme.titleMedium),
          const SizedBox(height: 6),
          Text(
            tg.passwordHint.isNotEmpty
                ? 'အရိပ်အမြွက်: ${tg.passwordHint}'
                : 'Telegram မှာ ထားထားတဲ့ စကားဝှက်ကို ရိုက်ပါ။',
            style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
          ),
          const SizedBox(height: 16),
          TextField(
            controller: _password,
            obscureText: true,
            autofillHints: const [AutofillHints.password],
            decoration: const InputDecoration(labelText: 'စကားဝှက်'),
            onSubmitted: (_) {
              if (!_busy) _run(() => tg.submitPassword(_password.text));
            },
          ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _busy
                ? null
                : () => _run(() => tg.submitPassword(_password.text)),
            child: Text(_busy ? 'စစ်နေပါတယ်…' : 'ဝင်မယ်'),
          ),
        ];
      case TgAuthState.waitRegistration:
        return [
          Text('Account အသစ် ဖွင့်မယ်', style: theme.textTheme.titleMedium),
          const SizedBox(height: 6),
          Text(
            'ဒီဖုန်းနံပါတ်မှာ Telegram account မရှိသေးပါ။ နာမည် ထည့်ပြီး ဖွင့်ပါ။',
            style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
          ),
          const SizedBox(height: 16),
          TextField(
            controller: _firstName,
            decoration: const InputDecoration(labelText: 'နာမည်'),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _lastName,
            decoration: const InputDecoration(
              labelText: 'နာမည် နောက်ပိုင်း (မထည့်လည်း ရ)',
            ),
          ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _busy
                ? null
                : () =>
                      _run(() => tg.register(_firstName.text, _lastName.text)),
            child: Text(_busy ? 'ဖွင့်နေပါတယ်…' : 'Account ဖွင့်မယ်'),
          ),
        ];
      case TgAuthState.waitOtherDevice:
        return [
          const Icon(Icons.qr_code_2_outlined, size: 44),
          const SizedBox(height: 12),
          Text(
            'တခြား device ကနေ အတည်ပြုပါ',
            textAlign: TextAlign.center,
            style: theme.textTheme.titleMedium,
          ),
          const SizedBox(height: 8),
          if (tg.otherDeviceLink.isNotEmpty) ...[
            Center(
              child: Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(16),
                ),
                child: QrImageView(
                  data: tg.otherDeviceLink,
                  size: 220,
                  backgroundColor: Colors.white,
                ),
              ),
            ),
            const SizedBox(height: 12),
          ],
          SelectableText(tg.otherDeviceLink, textAlign: TextAlign.center),
        ];
      case TgAuthState.ready:
        return const [Center(child: CircularProgressIndicator())];
    }
  }
}

// ---------------------------------------------------------------------------
// Chat screen: bubbles + glass composer pill, like webapp
// ---------------------------------------------------------------------------
class TelegramChatScreen extends StatefulWidget {
  final TelegramService telegram;
  final TgChat chat;
  const TelegramChatScreen({
    super.key,
    required this.telegram,
    required this.chat,
  });

  @override
  State<TelegramChatScreen> createState() => _TelegramChatScreenState();
}

class _TelegramChatScreenState extends State<TelegramChatScreen> {
  final List<TgMessage> _messages = []; // ascending (oldest first)
  final _composer = TextEditingController();
  final _scroll = ScrollController();
  StreamSubscription<TgMessage>? _newSub;
  StreamSubscription<Map<String, dynamic>>? _eventSub;
  bool _loading = true;
  bool _loadingOlder = false;
  bool _hasOlder = true;
  bool _sending = false;
  bool _recording = false;
  int _recordSeconds = 0;
  Timer? _recordTimer;
  TgMessage? _replyTo;
  TgMessage? _editing;
  TgMessage? _pinned;
  String? _error;

  TelegramService get tg => widget.telegram;
  TgChat get chat => widget.chat;

  @override
  void initState() {
    super.initState();
    tg.openChat(chat.id);
    _loadInitial();
    tg.pinnedMessage(chat.id).then((m) {
      if (mounted) setState(() => _pinned = m);
    });
    _newSub = tg.newMessages.listen((msg) {
      if (msg.chatId != chat.id || !mounted) return;
      setState(() {
        _messages.removeWhere((m) => m.id == msg.id);
        _messages.add(msg);
        _messages.sort((a, b) => a.id.compareTo(b.id));
      });
      tg.markRead(chat.id, [msg.id]);
      _scrollToBottom();
    });
    _eventSub = tg.messageEvents.listen((u) {
      if (!mounted) return;
      final type = u['@type'];
      if (type == 'updateDeleteMessages' && u['chat_id'] == chat.id) {
        final ids = (u['message_ids'] as List? ?? const [])
            .map((e) => e is int ? e : int.tryParse('$e') ?? 0)
            .toSet();
        setState(() => _messages.removeWhere((m) => ids.contains(m.id)));
      } else if (type == 'updateMessageContent' && u['chat_id'] == chat.id) {
        final content = (u['new_content'] as Map?)?.cast<String, dynamic>();
        final idx = _messages.indexWhere((m) => m.id == u['message_id']);
        if (content != null && idx >= 0) {
          final parsed = TgMessage.parseContent(content);
          setState(() {
            _messages[idx].text = parsed.$1;
            _messages[idx].mediaLabel = parsed.$2;
            _messages[idx].editDate =
                DateTime.now().millisecondsSinceEpoch ~/ 1000;
            TgMessage.fillMedia(_messages[idx], content);
          });
        }
      } else if (type == 'updateMessageInteractionInfo' &&
          u['chat_id'] == chat.id) {
        final idx = _messages.indexWhere((m) => m.id == u['message_id']);
        if (idx >= 0) {
          final info = (u['interaction_info'] as Map?)
              ?.cast<String, dynamic>();
          setState(() => TgMessage.fillInteraction(_messages[idx], info));
        }
      } else if (type == 'updateMessageSendSucceeded' &&
          u['chat_id'] == chat.id) {
        final oldId = u['old_message_id'];
        final m = (u['message'] as Map?)?.cast<String, dynamic>();
        if (m != null) {
          setState(() {
            _messages.removeWhere((x) => x.id == oldId);
            final msg = TgMessage.fromJson(m);
            _messages.removeWhere((x) => x.id == msg.id);
            _messages.add(msg);
            _messages.sort((a, b) => a.id.compareTo(b.id));
          });
        }
      } else if (type == 'updateFile') {
        setState(() {}); // photo downloads refresh bubbles
      }
    });
    _scroll.addListener(() {
      if (_scroll.position.pixels < 240 && !_loadingOlder && _hasOlder) {
        _loadOlder();
      }
    });
  }

  @override
  void dispose() {
    _newSub?.cancel();
    _eventSub?.cancel();
    _recordTimer?.cancel();
    if (_recording) NativeMedia.cancelRecord();
    tg.closeChat(chat.id);
    _composer.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _loadInitial() async {
    try {
      final page = await tg.chatHistory(chat.id, limit: 50);
      if (!mounted) return;
      setState(() {
        _messages
          ..clear()
          ..addAll(page.reversed);
        _loading = false;
        _hasOlder = page.length >= 20;
      });
      if (page.isNotEmpty) {
        tg.markRead(chat.id, [page.first.id]);
      }
      _scrollToBottom(jump: true);
      // Resolve sender names for group chats.
      for (final m in _messages) {
        if (m.senderUserId != 0 && tg.userById(m.senderUserId) == null) {
          unawaited(tg.ensureUser(m.senderUserId));
        }
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e is TgException ? e.burmese : '$e';
      });
    }
  }

  Future<void> _loadOlder() async {
    if (_messages.isEmpty) return;
    _loadingOlder = true;
    final beforeHeight = _scroll.hasClients
        ? _scroll.position.maxScrollExtent
        : 0.0;
    final beforePixels = _scroll.hasClients ? _scroll.position.pixels : 0.0;
    try {
      final page = await tg.chatHistory(
        chat.id,
        fromMessageId: _messages.first.id,
        limit: 50,
      );
      if (!mounted) return;
      final known = _messages.map((m) => m.id).toSet();
      final older = page.where((m) => !known.contains(m.id)).toList();
      setState(() {
        _messages.insertAll(0, older.reversed);
        _hasOlder = older.length >= 20;
      });
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) {
          final delta = _scroll.position.maxScrollExtent - beforeHeight;
          _scroll.jumpTo(beforePixels + delta);
        }
      });
    } catch (_) {
      _hasOlder = false;
    } finally {
      _loadingOlder = false;
    }
  }

  void _scrollToBottom({bool jump = false}) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scroll.hasClients) return;
      final max = _scroll.position.maxScrollExtent;
      if (jump) {
        _scroll.jumpTo(max);
      } else {
        _scroll.animateTo(
          max,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
        );
      }
    });
  }

  void _snack(Object e) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(e is TgException ? e.burmese : '$e')),
    );
  }

  Future<void> _send() async {
    final text = _composer.text.trim();
    if (text.isEmpty || _sending) return;
    _sending = true;
    _composer.clear();
    final editing = _editing;
    final replyTo = _replyTo;
    setState(() {
      _editing = null;
      _replyTo = null;
    });
    try {
      if (editing != null) {
        await tg.editMessageText(chat.id, editing.id, text);
        if (mounted) setState(() => editing.text = text);
      } else {
        final msg = await tg.sendTextReply(chat.id, text, replyTo?.id ?? 0);
        if (!mounted) return;
        setState(() {
          _messages.removeWhere((m) => m.id == msg.id);
          _messages.add(msg);
          _messages.sort((a, b) => a.id.compareTo(b.id));
        });
        _scrollToBottom();
      }
    } catch (e) {
      if (mounted) _composer.text = text;
      _snack(e);
    } finally {
      _sending = false;
      if (mounted) setState(() {});
    }
  }

  Future<void> _attach(String mime) async {
    try {
      final picked = await NativeMedia.pickFile(mime: mime);
      if (picked == null || !mounted) return;
      final caption = _composer.text.trim();
      _composer.clear();
      final replyTo = _replyTo;
      setState(() => _replyTo = null);
      final msg = await tg.sendMediaFile(
        chat.id,
        picked.path,
        kind: picked.kind,
        caption: caption,
        replyToMessageId: replyTo?.id ?? 0,
      );
      if (!mounted) return;
      setState(() {
        _messages.removeWhere((m) => m.id == msg.id);
        _messages.add(msg);
        _messages.sort((a, b) => a.id.compareTo(b.id));
      });
      _scrollToBottom();
    } on PlatformException catch (e) {
      _snack('ဖိုင် ရွေးလို့ မရပါ: ${e.message ?? e.code}');
    } catch (e) {
      _snack(e);
    }
  }

  void _showAttachSheet() {
    showModalBottomSheet<void>(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.image_outlined, size: 22),
              title: const Text('ဓာတ်ပုံ / ဗီဒီယို'),
              onTap: () {
                Navigator.pop(ctx);
                _attach('image/*');
              },
            ),
            ListTile(
              leading: const Icon(Icons.videocam_outlined, size: 22),
              title: const Text('ဗီဒီယို'),
              onTap: () {
                Navigator.pop(ctx);
                _attach('video/*');
              },
            ),
            ListTile(
              leading: const Icon(Icons.insert_drive_file_outlined, size: 22),
              title: const Text('ဖိုင်'),
              onTap: () {
                Navigator.pop(ctx);
                _attach('*/*');
              },
            ),
            ListTile(
              leading: const Icon(Icons.emoji_emotions_outlined, size: 22),
              title: const Text('Sticker'),
              onTap: () {
                Navigator.pop(ctx);
                _stickerPicker();
              },
            ),
            ListTile(
              leading: const Icon(Icons.gif_box_outlined, size: 22),
              title: const Text('GIF'),
              onTap: () {
                Navigator.pop(ctx);
                _gifPicker();
              },
            ),
            ListTile(
              leading: const Icon(Icons.poll_outlined, size: 22),
              title: const Text('စစ်တမ်း (Poll)'),
              onTap: () {
                Navigator.pop(ctx);
                _createPoll();
              },
            ),
            ListTile(
              leading: const Icon(Icons.location_on_outlined, size: 22),
              title: const Text('တည်နေရာ'),
              onTap: () {
                Navigator.pop(ctx);
                _sendLocation();
              },
            ),
            ListTile(
              leading: const Icon(Icons.person_outline, size: 22),
              title: const Text('အဆက်အသွယ်'),
              onTap: () {
                Navigator.pop(ctx);
                _contactPicker();
              },
            ),
            ListTile(
              leading: const Icon(Icons.schedule_send_outlined, size: 22),
              title: const Text('အချိန်သတ်မှတ် ပို့မယ်'),
              subtitle: const Text('Composer ထဲက စာကို နောက်မှ ပို့မယ်'),
              onTap: () {
                Navigator.pop(ctx);
                _scheduleSend();
              },
            ),
            ListTile(
              leading: const Icon(Icons.schedule_outlined, size: 22),
              title: const Text('သတ်မှတ်ထားတာတွေ ကြည့်မယ်'),
              onTap: () {
                Navigator.pop(ctx);
                _viewScheduled();
              },
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_outlined, size: 22),
              title: const Text('ဓာတ်ပုံ Album (အများကြီး)'),
              onTap: () async {
                Navigator.pop(ctx);
                try {
                  final paths = await NativeMedia.pickMultipleImages();
                  if (paths.isEmpty) return;
                  await tg.sendPhotoAlbum(chat.id, paths.take(10).toList());
                } catch (e) {
                  _snack(e);
                }
              },
            ),
            ListTile(
              leading: const Icon(Icons.notifications_off_outlined, size: 22),
              title: const Text('အသံမမြည် ပို့မယ် (Silent)'),
              subtitle: const Text('Composer ထဲက စာကို'),
              onTap: () async {
                Navigator.pop(ctx);
                final text = _composer.text.trim();
                if (text.isEmpty) {
                  _snack('အရင် စာရိုက်ပါ');
                  return;
                }
                try {
                  await tg.sendSilentText(chat.id, text);
                  _composer.clear();
                  if (mounted) setState(() {});
                } catch (e) {
                  _snack(e);
                }
              },
            ),
            ListTile(
              leading: const Icon(Icons.online_prediction_outlined, size: 22),
              title: const Text('Online ဖြစ်မှ ပို့မယ်'),
              subtitle: const Text('Composer ထဲက စာကို'),
              onTap: () async {
                Navigator.pop(ctx);
                final text = _composer.text.trim();
                if (text.isEmpty) {
                  _snack('အရင် စာရိုက်ပါ');
                  return;
                }
                try {
                  await tg.sendWhenOnlineText(chat.id, text);
                  _composer.clear();
                  if (mounted) setState(() {});
                  _snack('Online ဖြစ်ရင် ပို့ဖို့ သိမ်းပြီးပါပြီ');
                } catch (e) {
                  _snack(e);
                }
              },
            ),
            ListTile(
              leading: const Icon(Icons.my_location_outlined, size: 22),
              title: const Text('Live location (၁၅ မိနစ်)'),
              onTap: () async {
                Navigator.pop(ctx);
                try {
                  final loc = await NativeMedia.getLocation();
                  await tg.sendLiveLocation(
                    chat.id,
                    loc.latitude,
                    loc.longitude,
                  );
                } catch (e) {
                  _snack(e);
                }
              },
            ),
            ListTile(
              leading: const Icon(Icons.quiz_outlined, size: 22),
              title: const Text('Quiz Poll'),
              onTap: () {
                Navigator.pop(ctx);
                _createQuiz();
              },
            ),
            ListTile(
              leading: const Icon(Icons.fiber_smart_record_outlined, size: 22),
              title: const Text('Round video note'),
              subtitle: const Text('ကင်မရာနဲ့ ရိုက်ပြီး ပို့မယ်'),
              onTap: () async {
                Navigator.pop(ctx);
                try {
                  final path = await NativeMedia.recordVideo();
                  if (path == null) return;
                  await tg.sendVideoNote(chat.id, path, 0);
                } catch (e) {
                  _snack(e);
                }
              },
            ),
            ListTile(
              leading: const Icon(Icons.visibility_off_outlined, size: 22),
              title: const Text('View-once ဓာတ်ပုံ'),
              subtitle: const Text('တစ်ခါကြည့်ပြီး ပျက်မယ်'),
              onTap: () async {
                Navigator.pop(ctx);
                try {
                  final picked = await NativeMedia.pickFile(mime: 'image/*');
                  if (picked == null) return;
                  await tg.sendViewOncePhoto(chat.id, picked.path, 0);
                } catch (e) {
                  _snack(e);
                }
              },
            ),
            ListTile(
              leading: const Icon(Icons.timer_outlined, size: 22),
              title: const Text('TTL ဓာတ်ပုံ (၁၀ စက္ကန့်)'),
              onTap: () async {
                Navigator.pop(ctx);
                try {
                  final picked = await NativeMedia.pickFile(mime: 'image/*');
                  if (picked == null) return;
                  await tg.sendViewOncePhoto(chat.id, picked.path, 10);
                } catch (e) {
                  _snack(e);
                }
              },
            ),
            ListTile(
              leading: const Icon(Icons.auto_awesome_outlined, size: 22),
              title: const Text('Message effect နဲ့ ပို့မယ်'),
              subtitle: const Text('Composer ထဲက စာကို'),
              onTap: () {
                Navigator.pop(ctx);
                _sendWithEffect();
              },
            ),
            ListTile(
              leading: const Icon(Icons.quickreply_outlined, size: 22),
              title: const Text('Quick reply'),
              onTap: () {
                Navigator.pop(ctx);
                _quickReplyPicker();
              },
            ),
            ListTile(
              leading: const Icon(Icons.casino_outlined, size: 22),
              title: const Text('Dice 🎲'),
              onTap: () async {
                Navigator.pop(ctx);
                try {
                  await tg.sendDice(chat.id, '🎲');
                } catch (e) {
                  _snack(e);
                }
              },
            ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
  }

  Future<void> _toggleRecord() async {
    if (_recording) {
      _recordTimer?.cancel();
      setState(() => _recording = false);
      try {
        final rec = await NativeMedia.stopRecord();
        if (rec == null) {
          _snack('အသံ တိုလွန်းလို့ မပို့ပါ');
          return;
        }
        // OGG/Opus = real voice note; AAC fallback goes as audio file.
        final msg = await tg.sendMediaFile(
          chat.id,
          rec.path,
          kind: rec.format == 'ogg' ? 'voice' : 'audio',
          duration: rec.duration,
        );
        if (!mounted) return;
        setState(() {
          _messages.removeWhere((m) => m.id == msg.id);
          _messages.add(msg);
          _messages.sort((a, b) => a.id.compareTo(b.id));
        });
        _scrollToBottom();
      } catch (e) {
        _snack(e);
      }
      return;
    }
    try {
      await NativeMedia.startRecord();
      if (!mounted) return;
      setState(() {
        _recording = true;
        _recordSeconds = 0;
      });
      _recordTimer = Timer.periodic(const Duration(seconds: 1), (_) {
        if (mounted) setState(() => _recordSeconds++);
      });
    } on PlatformException catch (e) {
      _snack(
        e.code == 'NO_PERMISSION'
            ? 'အသံသွင်းဖို့ microphone permission လိုပါတယ်။ ဆက်တင်မှာ ခွင့်ပြုပါ။'
            : 'အသံ သွင်းလို့ မရပါ: ${e.message ?? e.code}',
      );
    }
  }

  Future<void> _cancelRecord() async {
    _recordTimer?.cancel();
    setState(() => _recording = false);
    await NativeMedia.cancelRecord();
  }

  Future<void> _sendLocation() async {
    try {
      final loc = await NativeMedia.getLocation();
      final msg = await tg.sendLocation(chat.id, loc.latitude, loc.longitude);
      if (!mounted) return;
      setState(() {
        _messages.removeWhere((m) => m.id == msg.id);
        _messages.add(msg);
        _messages.sort((a, b) => a.id.compareTo(b.id));
      });
      _scrollToBottom();
    } on PlatformException catch (e) {
      _snack(
        e.code == 'NO_PERMISSION'
            ? 'တည်နေရာအတွက် location permission လိုပါတယ်'
            : 'တည်နေရာ မရပါ: ${e.message ?? e.code}',
      );
    } catch (e) {
      _snack(e);
    }
  }

  void _contactPicker() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: SizedBox(
          height: MediaQuery.of(ctx).size.height * 0.7,
          child: Column(
            children: [
              const Padding(
                padding: EdgeInsets.all(16),
                child: Text(
                  'အဆက်အသွယ် ပို့မယ်',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                ),
              ),
              Expanded(
                child: tg.contacts.isEmpty
                    ? const Center(child: Text('အဆက်အသွယ် မရှိသေးပါ'))
                    : ListView.builder(
                        itemCount: tg.contacts.length,
                        itemBuilder: (c, i) {
                          final user = tg.contacts[i];
                          return ListTile(
                            leading: TgAvatar(
                              name: user.displayName,
                              photoPath: user.photoPath,
                              miniThumb: user.miniThumb,
                              size: 40,
                            ),
                            title: Text(user.displayName),
                            subtitle: user.phoneNumber.isNotEmpty
                                ? Text(user.phoneNumber)
                                : null,
                            onTap: () async {
                              Navigator.pop(ctx);
                              try {
                                await tg.sendContactCard(chat.id, user);
                              } catch (e) {
                                _snack(e);
                              }
                            },
                          );
                        },
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _createPoll() {
    final question = TextEditingController();
    final options = [TextEditingController(), TextEditingController()];
    var anonymous = true;
    var multiple = false;
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => SafeArea(
          child: Padding(
            padding: EdgeInsets.fromLTRB(
              16,
              16,
              16,
              16 + MediaQuery.of(ctx).viewInsets.bottom,
            ),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'စစ်တမ်း (Poll) အသစ်',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: question,
                    decoration: const InputDecoration(
                      labelText: 'မေးခွန်း',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  for (var i = 0; i < options.length; i++) ...[
                    TextField(
                      controller: options[i],
                      decoration: InputDecoration(
                        labelText: 'ရွေးချယ်စရာ ${i + 1}',
                        border: const OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 8),
                  ],
                  if (options.length < 10)
                    TextButton.icon(
                      onPressed: () =>
                          setSheet(() => options.add(TextEditingController())),
                      icon: const Icon(Icons.add, size: 18),
                      label: const Text('ရွေးချယ်စရာ ထပ်ထည့်မယ်'),
                    ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('အမည်မသိ မဲပေးခြင်း'),
                    value: anonymous,
                    onChanged: (v) => setSheet(() => anonymous = v),
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('အဖြေ အများကြီး ရွေးခွင့်'),
                    value: multiple,
                    onChanged: (v) => setSheet(() => multiple = v),
                  ),
                  const SizedBox(height: 8),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: () async {
                        final q = question.text.trim();
                        final opts = options
                            .map((c) => c.text.trim())
                            .where((t) => t.isNotEmpty)
                            .toList();
                        if (q.isEmpty || opts.length < 2) {
                          _snack('မေးခွန်းနဲ့ ရွေးချယ်စရာ အနည်းဆုံး ၂ ခု ဖြည့်ပါ');
                          return;
                        }
                        Navigator.pop(ctx);
                        try {
                          await tg.sendPoll(
                            chat.id,
                            question: q,
                            options: opts,
                            isAnonymous: anonymous,
                            allowsMultiple: multiple,
                          );
                        } catch (e) {
                          _snack(e);
                        }
                      },
                      child: const Text('Poll ပို့မယ်'),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  void _createQuiz() {
    final question = TextEditingController();
    final options = [TextEditingController(), TextEditingController()];
    var correct = 0;
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => SafeArea(
          child: Padding(
            padding: EdgeInsets.fromLTRB(
              16,
              16,
              16,
              16 + MediaQuery.of(ctx).viewInsets.bottom,
            ),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Quiz အသစ်',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: question,
                    decoration: const InputDecoration(
                      labelText: 'မေးခွန်း',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  for (var i = 0; i < options.length; i++) ...[
                    Row(
                      children: [
                        Radio<int>(
                          value: i,
                          groupValue: correct,
                          onChanged: (v) => setSheet(() => correct = v ?? 0),
                        ),
                        Expanded(
                          child: TextField(
                            controller: options[i],
                            decoration: InputDecoration(
                              labelText:
                                  'အဖြေ ${i + 1}${i == correct ? ' (အမှန်)' : ''}',
                              border: const OutlineInputBorder(),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                  ],
                  if (options.length < 10)
                    TextButton.icon(
                      onPressed: () =>
                          setSheet(() => options.add(TextEditingController())),
                      icon: const Icon(Icons.add, size: 18),
                      label: const Text('အဖြေ ထပ်ထည့်မယ်'),
                    ),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: () async {
                        final q = question.text.trim();
                        final opts = options
                            .map((c) => c.text.trim())
                            .where((t) => t.isNotEmpty)
                            .toList();
                        if (q.isEmpty || opts.length < 2) {
                          _snack('မေးခွန်းနဲ့ အဖြေ အနည်းဆုံး ၂ ခု ဖြည့်ပါ');
                          return;
                        }
                        Navigator.pop(ctx);
                        try {
                          await tg.sendQuiz(
                            chat.id,
                            question: q,
                            options: opts,
                            correctOptionId: correct.clamp(0, opts.length - 1),
                          );
                        } catch (e) {
                          _snack(e);
                        }
                      },
                      child: const Text('Quiz ပို့မယ်'),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  void _stickerPicker() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: SizedBox(
          height: MediaQuery.of(ctx).size.height * 0.55,
          child: FutureBuilder(
            future: tg.recentStickers(),
            builder: (ctx, snap) {
              if (!snap.hasData) {
                return const Center(child: CircularProgressIndicator());
              }
              final stickers = snap.data!;
              if (stickers.isEmpty) {
                return const Center(
                  child: Text(
                    'Sticker မရှိသေးပါ — အခြား Telegram app မှာ သုံးထားတဲ့ sticker တွေ ဒီမှာ ပေါ်ပါမယ်',
                  ),
                );
              }
              return GridView.builder(
                padding: const EdgeInsets.all(16),
                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: 4,
                  mainAxisSpacing: 8,
                  crossAxisSpacing: 8,
                ),
                itemCount: stickers.length,
                itemBuilder: (c, i) {
                  final st = stickers[i];
                  return InkWell(
                    borderRadius: BorderRadius.circular(12),
                    onTap: () async {
                      Navigator.pop(ctx);
                      try {
                        await tg.sendStickerByRemoteId(chat.id, st.remoteId);
                      } catch (e) {
                        _snack(e);
                      }
                    },
                    child: _RemoteThumb(
                      telegram: tg,
                      fileId: st.thumbFileId != 0
                          ? st.thumbFileId
                          : st.fileId,
                      fallback: st.emoji.isEmpty ? '🙂' : st.emoji,
                    ),
                  );
                },
              );
            },
          ),
        ),
      ),
    );
  }

  void _gifPicker() {
    final controller = TextEditingController();
    var results =
        <({int thumbFileId, String remoteId, String fileName})>[];
    var searching = false;
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => SafeArea(
          child: SizedBox(
            height: MediaQuery.of(ctx).size.height * 0.7,
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                  child: TextField(
                    controller: controller,
                    autofocus: true,
                    decoration: const InputDecoration(
                      hintText: 'GIF ရှာမယ်',
                      prefixIcon: Icon(Icons.search, size: 20),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.all(Radius.circular(999)),
                      ),
                    ),
                    onSubmitted: (q) async {
                      if (q.trim().isEmpty) return;
                      setSheet(() => searching = true);
                      final found = await tg.searchGifs(q.trim());
                      setSheet(() {
                        results = found;
                        searching = false;
                      });
                    },
                  ),
                ),
                if (searching) const LinearProgressIndicator(),
                Expanded(
                  child: results.isEmpty
                      ? const Center(child: Text('GIF ရှာပြီး ရွေးပါ'))
                      : GridView.builder(
                          padding: const EdgeInsets.all(16),
                          gridDelegate:
                              const SliverGridDelegateWithFixedCrossAxisCount(
                                crossAxisCount: 3,
                                mainAxisSpacing: 8,
                                crossAxisSpacing: 8,
                              ),
                          itemCount: results.length,
                          itemBuilder: (c, i) {
                            final gif = results[i];
                            return InkWell(
                              borderRadius: BorderRadius.circular(12),
                              onTap: () async {
                                Navigator.pop(ctx);
                                try {
                                  await tg.sendGifByRemoteId(
                                    chat.id,
                                    gif.remoteId,
                                  );
                                } catch (e) {
                                  _snack(e);
                                }
                              },
                              child: _RemoteThumb(
                                telegram: tg,
                                fileId: gif.thumbFileId,
                                fallback: 'GIF',
                              ),
                            );
                          },
                        ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _scheduleSend() async {
    final text = _composer.text.trim();
    if (text.isEmpty) {
      _snack('အရင် စာရိုက်ပါ၊ ပြီးမှ ပို့မယ့်အချိန် ရွေးပါ');
      return;
    }
    final now = DateTime.now();
    final choice = await showModalBottomSheet<DateTime>(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Padding(
              padding: EdgeInsets.all(16),
              child: Text(
                'ဘယ်အချိန် ပို့မလဲ?',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
              ),
            ),
            ListTile(
              leading: const Icon(Icons.schedule_outlined, size: 21),
              title: const Text('၁ နာရီကြာရင်'),
              onTap: () =>
                  Navigator.pop(ctx, now.add(const Duration(hours: 1))),
            ),
            ListTile(
              leading: const Icon(Icons.schedule_outlined, size: 21),
              title: const Text('မနက်ဖြန် မနက် ၉ နာရီ'),
              onTap: () => Navigator.pop(
                ctx,
                DateTime(now.year, now.month, now.day + 1, 9),
              ),
            ),
            ListTile(
              leading: const Icon(Icons.calendar_month_outlined, size: 21),
              title: const Text('ရက်နဲ့ အချိန် ရွေးမယ်'),
              onTap: () async {
                final date = await showDatePicker(
                  context: ctx,
                  initialDate: now.add(const Duration(days: 1)),
                  firstDate: now,
                  lastDate: now.add(const Duration(days: 365)),
                );
                if (date == null || !ctx.mounted) return;
                final time = await showTimePicker(
                  context: ctx,
                  initialTime: const TimeOfDay(hour: 9, minute: 0),
                );
                if (time == null || !ctx.mounted) return;
                Navigator.pop(
                  ctx,
                  DateTime(
                    date.year,
                    date.month,
                    date.day,
                    time.hour,
                    time.minute,
                  ),
                );
              },
            ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
    if (choice == null) return;
    try {
      await tg.sendScheduledText(
        chat.id,
        text,
        choice.millisecondsSinceEpoch ~/ 1000,
      );
      _composer.clear();
      if (mounted) setState(() {});
      _snack('အချိန်သတ်မှတ် ပို့ဖို့ သိမ်းပြီးပါပြီ');
    } catch (e) {
      _snack(e);
    }
  }

  void _viewScheduled() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: SizedBox(
          height: MediaQuery.of(ctx).size.height * 0.6,
          child: FutureBuilder(
            future: tg.scheduledMessages(chat.id),
            builder: (ctx, snap) {
              if (!snap.hasData) {
                return const Center(child: CircularProgressIndicator());
              }
              final items = snap.data!;
              if (items.isEmpty) {
                return const Center(
                  child: Text('အချိန်သတ်မှတ်ထားတဲ့ မက်ဆေ့ချ် မရှိပါ'),
                );
              }
              return ListView.builder(
                itemCount: items.length,
                itemBuilder: (c, i) => ListTile(
                  leading: const Icon(Icons.schedule_outlined, size: 21),
                  title: Text(
                    items[i].preview,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                  subtitle: Text(_fmtTime(items[i].dateTime)),
                ),
              );
            },
          ),
        ),
      ),
    );
  }

  Future<void> _sendWithEffect() async {
    final text = _composer.text.trim();
    if (text.isEmpty) {
      _snack('အရင် စာရိုက်ပါ');
      return;
    }
    final effects = await tg.availableMessageEffects();
    if (!mounted) return;
    if (effects.isEmpty) {
      _snack('Message effect မရပါ (Premium လိုနိုင်ပါတယ်)');
      return;
    }
    final chosen = await showModalBottomSheet<int>(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Wrap(
            spacing: 10,
            runSpacing: 10,
            children: [
              for (final e in effects)
                InkWell(
                  borderRadius: BorderRadius.circular(14),
                  onTap: () => Navigator.pop(
                    ctx,
                    (e['id'] as num?)?.toInt() ?? 0,
                  ),
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 10,
                    ),
                    decoration: BoxDecoration(
                      color: Theme.of(
                        ctx,
                      ).colorScheme.surfaceContainerHighest,
                      borderRadius: BorderRadius.circular(14),
                    ),
                    child: Text(
                      '${e['emoji'] ?? '✨'}',
                      style: const TextStyle(fontSize: 22),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
    if (chosen == null || chosen == 0) return;
    try {
      await tg.sendTextWithEffect(chat.id, text, chosen);
      _composer.clear();
      if (mounted) setState(() {});
    } catch (e) {
      _snack(e);
    }
  }

  void _quickReplyPicker() {
    showModalBottomSheet<void>(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final reply in Store.quickReplies)
              ListTile(
                leading: const Icon(Icons.quickreply_outlined, size: 21),
                title: Text(reply),
                onTap: () async {
                  Navigator.pop(ctx);
                  try {
                    await tg.sendText(chat.id, reply);
                  } catch (e) {
                    _snack(e);
                  }
                },
              ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
  }

  void _searchInChat() {
    final controller = TextEditingController();
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) {
        var hits = <TgMessage>[];
        var searching = false;
        return StatefulBuilder(
          builder: (ctx, setSheet) => SafeArea(
            child: SizedBox(
              height: MediaQuery.of(ctx).size.height * 0.75,
              child: Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                    child: TextField(
                      controller: controller,
                      autofocus: true,
                      decoration: const InputDecoration(
                        hintText: 'ဒီ chat မှာ ရှာမယ်',
                        prefixIcon: Icon(Icons.search, size: 20),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.all(Radius.circular(999)),
                        ),
                      ),
                      onSubmitted: (q) async {
                        if (q.trim().isEmpty) return;
                        setSheet(() => searching = true);
                        final found = await tg.searchMessagesInChat(
                          chat.id,
                          q.trim(),
                        );
                        setSheet(() {
                          hits = found;
                          searching = false;
                        });
                      },
                    ),
                  ),
                  if (searching) const LinearProgressIndicator(),
                  Expanded(
                    child: hits.isEmpty
                        ? const Center(child: Text('ရှာတွေ့တာ မရှိသေးပါ'))
                        : ListView.builder(
                            itemCount: hits.length,
                            itemBuilder: (c, i) => ListTile(
                              title: Text(
                                hits[i].preview,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                              subtitle: Text(_fmtTime(hits[i].dateTime)),
                              onTap: () => Navigator.pop(ctx),
                            ),
                          ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  void _messageActions(TgMessage msg) {
    const emojis = ['👍', '❤️', '🔥', '😂', '😢', '🙏', '👏', '🎉'];
    showModalBottomSheet<void>(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                children: [
                  for (final e in emojis)
                    InkWell(
                      customBorder: const CircleBorder(),
                      onTap: () async {
                        Navigator.pop(ctx);
                        try {
                          final mine = msg.reactions.any(
                            (r) => r.emoji == e && r.chosen,
                          );
                          if (mine) {
                            await tg.removeReaction(chat.id, msg.id, e);
                          } else {
                            await tg.addReaction(chat.id, msg.id, e);
                          }
                        } catch (err) {
                          _snack(err);
                        }
                      },
                      child: Padding(
                        padding: const EdgeInsets.all(6),
                        child: Text(e, style: const TextStyle(fontSize: 26)),
                      ),
                    ),
                ],
              ),
            ),
            if (chat.isChannel)
              ListTile(
                leading: const Icon(Icons.mode_comment_outlined, size: 21),
                title: Text(
                  'Comments${msg.replyCount > 0 ? ' (${msg.replyCount})' : ''}',
                ),
                onTap: () {
                  Navigator.pop(ctx);
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => _CommentsScreen(
                        telegram: tg,
                        channel: chat,
                        message: msg,
                      ),
                    ),
                  );
                },
              ),
            ListTile(
              leading: const Icon(Icons.reply_outlined, size: 21),
              title: const Text('ပြန်ဖြေမယ်'),
              onTap: () {
                Navigator.pop(ctx);
                setState(() {
                  _replyTo = msg;
                  _editing = null;
                });
              },
            ),
            if (msg.text.isNotEmpty)
              ListTile(
                leading: const Icon(Icons.copy_outlined, size: 21),
                title: const Text('ကူးယူမယ်'),
                onTap: () async {
                  Navigator.pop(ctx);
                  // Never copy service-chat codes via long-press shortcut
                  // into clipboard history silently — user can still select
                  // text inside the chat deliberately.
                  await Clipboard.setData(ClipboardData(text: msg.text));
                  _snack('ကူးယူပြီးပါပြီ');
                },
              ),
            if (msg.text.isNotEmpty)
              ListTile(
                leading: const Icon(Icons.translate_outlined, size: 21),
                title: const Text('မြန်မာလို ဘာသာပြန်မယ်'),
                onTap: () async {
                  Navigator.pop(ctx);
                  final translated = await tg.translateMessage(
                    chat.id,
                    msg.id,
                    'my',
                  );
                  if (!mounted) return;
                  showDialog<void>(
                    context: context,
                    builder: (d) => AlertDialog(
                      title: const Text('ဘာသာပြန်'),
                      content: Text(translated ?? 'ဘာသာပြန်လို့ မရပါ'),
                      actions: [
                        TextButton(
                          onPressed: () => Navigator.pop(d),
                          child: const Text('ပိတ်မယ်'),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ListTile(
              leading: const Icon(Icons.forward_outlined, size: 21),
              title: const Text('ရှေ့ဆက်ပို့မယ် (Forward)'),
              onTap: () {
                Navigator.pop(ctx);
                _forwardPicker(msg);
              },
            ),
            ListTile(
              leading: const Icon(Icons.push_pin_outlined, size: 21),
              title: Text(
                _pinned?.id == msg.id ? 'Pin ဖြုတ်မယ်' : 'Pin လုပ်မယ်',
              ),
              onTap: () async {
                Navigator.pop(ctx);
                try {
                  if (_pinned?.id == msg.id) {
                    await tg.unpinMessage(chat.id, msg.id);
                    if (mounted) setState(() => _pinned = null);
                  } else {
                    await tg.pinMessage(chat.id, msg.id);
                    if (mounted) setState(() => _pinned = msg);
                  }
                } catch (e) {
                  _snack(e);
                }
              },
            ),
            if (msg.isOutgoing && msg.text.isNotEmpty)
              ListTile(
                leading: const Icon(Icons.edit_outlined, size: 21),
                title: const Text('ပြင်မယ်'),
                onTap: () {
                  Navigator.pop(ctx);
                  setState(() {
                    _editing = msg;
                    _replyTo = null;
                    _composer.text = msg.text;
                  });
                },
              ),
            ListTile(
              leading: const Icon(
                Icons.delete_outline,
                size: 21,
                color: XColors.danger,
              ),
              title: const Text(
                'ဖျက်မယ်',
                style: TextStyle(color: XColors.danger),
              ),
              onTap: () async {
                Navigator.pop(ctx);
                final ok = await showDialog<bool>(
                  context: context,
                  builder: (d) => AlertDialog(
                    title: const Text('မက်ဆေ့ချ် ဖျက်မလား?'),
                    content: Text(
                      msg.isOutgoing
                          ? 'နှစ်ဖက်လုံးဆီက ဖျက်ပါမယ်။'
                          : 'ကိုယ့်ဘက်ကပဲ ဖျက်ပါမယ်။',
                    ),
                    actions: [
                      TextButton(
                        onPressed: () => Navigator.pop(d, false),
                        child: const Text('မဖျက်ဘူး'),
                      ),
                      FilledButton(
                        style: FilledButton.styleFrom(
                          backgroundColor: XColors.danger,
                        ),
                        onPressed: () => Navigator.pop(d, true),
                        child: const Text('ဖျက်မယ်'),
                      ),
                    ],
                  ),
                );
                if (ok != true) return;
                try {
                  await tg.deleteMessages(
                    chat.id,
                    [msg.id],
                    revoke: msg.isOutgoing,
                  );
                  if (mounted) {
                    setState(
                      () => _messages.removeWhere((m) => m.id == msg.id),
                    );
                  }
                } catch (e) {
                  _snack(e);
                }
              },
            ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
  }

  void _forwardPicker(TgMessage msg) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: SizedBox(
          height: MediaQuery.of(ctx).size.height * 0.7,
          child: Column(
            children: [
              const Padding(
                padding: EdgeInsets.all(16),
                child: Text(
                  'ဘယ်သူ့ဆီ ပို့မလဲ?',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                ),
              ),
              Expanded(
                child: ListView.builder(
                  itemCount: tg.chats.length,
                  itemBuilder: (c, i) {
                    final target = tg.chats[i];
                    return ListTile(
                      leading: TgAvatar(
                        name: target.title,
                        photoPath: target.photoPath,
                        miniThumb: target.miniThumb,
                        size: 40,
                      ),
                      title: Text(
                        target.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      onTap: () async {
                        Navigator.pop(ctx);
                        try {
                          await tg.forwardMessages(target.id, chat.id, [
                            msg.id,
                          ]);
                          _snack('Forward ပို့ပြီးပါပြီ');
                        } catch (e) {
                          _snack(e);
                        }
                      },
                    );
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      backgroundColor: _chatBg(context),
      body: Column(
        children: [
          // Frosted chat header
          ClipRect(
            child: BackdropFilter(
              filter: ImageFilter.blur(sigmaX: 24, sigmaY: 24),
              child: Container(
                decoration: BoxDecoration(
                  color: theme.scaffoldBackgroundColor.withValues(alpha: 0.82),
                  border: Border(
                    bottom: BorderSide(color: theme.colorScheme.outline),
                  ),
                ),
                child: SafeArea(
                  bottom: false,
                  child: SizedBox(
                    height: 56,
                    child: Row(
                      children: [
                        IconButton(
                          icon: const Icon(Icons.arrow_back, size: 22),
                          onPressed: () => Navigator.of(context).pop(),
                        ),
                        GestureDetector(
                          onTap: () =>
                              openTgProfile(context, tg, chat: chat),
                          child: TgAvatar(
                            name: chat.title,
                            photoPath: chat.photoPath,
                            miniThumb: chat.miniThumb,
                            size: 40,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                chat.title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 16.5,
                                  fontWeight: FontWeight.w600,
                                  height: 1.4,
                                ),
                              ),
                              Text(
                                tg.typingByChat[chat.id] != null
                                    ? 'စာရိုက်နေတယ်…'
                                    : chat.isChannel
                                    ? 'ချန်နယ်'
                                    : chat.isGroup
                                    ? 'အုပ်စု'
                                    : (tg.userById(chat.id)?.isOnline == true
                                          ? 'online'
                                          : 'ပုဂ္ဂိုလ်ရေး chat'),
                                style: TextStyle(
                                  fontSize: 12.5,
                                  color: theme.colorScheme.onSurfaceVariant,
                                ),
                              ),
                            ],
                          ),
                        ),
                        if (chat.isPrivate)
                          IconButton(
                            icon: const Icon(Icons.call_outlined, size: 21),
                            tooltip: 'ဖုန်းခေါ်မယ်',
                            onPressed: () => showDialog<void>(
                              context: context,
                              builder: (d) => AlertDialog(
                                title: const Text('Telegram call'),
                                content: const Text(
                                  'APK မှာ call engine (NTgCalls) မပါသေးပါ။ '
                                  'Web version (xchat-mm.pages.dev) မှာ '
                                  'အသံ/ဗီဒီယို call ခေါ်နိုင်ပါတယ်။',
                                ),
                                actions: [
                                  TextButton(
                                    onPressed: () => Navigator.pop(d),
                                    child: const Text('ပိတ်မယ်'),
                                  ),
                                  FilledButton(
                                    onPressed: () {
                                      Navigator.pop(d);
                                      launchUrl(
                                        Uri.parse(
                                          'https://xchat-mm.pages.dev',
                                        ),
                                        mode: LaunchMode.externalApplication,
                                      );
                                    },
                                    child: const Text('Web မှာ ခေါ်မယ်'),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        IconButton(
                          icon: const Icon(Icons.search, size: 21),
                          tooltip: 'ဒီ chat မှာ ရှာမယ်',
                          onPressed: _searchInChat,
                        ),
                        IconButton(
                          icon: const Icon(Icons.more_vert, size: 21),
                          tooltip: 'နောက်ထပ်',
                          onPressed: () => _showChatActions(
                            context,
                            tg,
                            chat,
                            inChat: true,
                          ),
                        ),
                        const SizedBox(width: 4),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
          if (_pinned != null)
            Material(
              color: theme.colorScheme.surface,
              child: InkWell(
                onTap: () {},
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
                  decoration: BoxDecoration(
                    border: Border(
                      bottom: BorderSide(color: theme.colorScheme.outline),
                    ),
                  ),
                  child: Row(
                    children: [
                      Container(
                        width: 3,
                        height: 32,
                        color: theme.colorScheme.primary,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Pin လုပ်ထားသော မက်ဆေ့ချ်',
                              style: TextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w700,
                                color: theme.colorScheme.primary,
                              ),
                            ),
                            Text(
                              _pinned!.preview,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 13.5),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(32),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(_error!, textAlign: TextAlign.center),
                          const SizedBox(height: 14),
                          FilledButton(
                            onPressed: () {
                              setState(() {
                                _loading = true;
                                _error = null;
                              });
                              _loadInitial();
                            },
                            child: const Text('ထပ်စမ်းမယ်'),
                          ),
                        ],
                      ),
                    ),
                  )
                : _messages.isEmpty
                ? Center(
                    child: Text(
                      'စာ မရှိသေးပါ။ ပထမဆုံး စာ ပို့လိုက်ပါ။',
                      style: TextStyle(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                  )
                : ListView.builder(
                    controller: _scroll,
                    padding: const EdgeInsets.fromLTRB(18, 16, 18, 8),
                    itemCount: _messages.length,
                    itemBuilder: (context, i) {
                      final msg = _messages[i];
                      final prev = i > 0 ? _messages[i - 1] : null;
                      final showDate =
                          prev == null ||
                          _dayOf(prev.dateTime) != _dayOf(msg.dateTime);
                      final grouped =
                          prev != null &&
                          !showDate &&
                          prev.isOutgoing == msg.isOutgoing &&
                          prev.senderUserId == msg.senderUserId;
                      return Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (showDate) _DateSep(date: msg.dateTime),
                          _Bubble(
                            telegram: tg,
                            chat: chat,
                            message: msg,
                            grouped: grouped,
                            onLongPress: () => _messageActions(msg),
                            replyPreview: msg.replyToMessageId == 0
                                ? null
                                : _messages
                                      .where(
                                        (m) => m.id == msg.replyToMessageId,
                                      )
                                      .map((m) => m.preview)
                                      .firstOrNull,
                          ),
                        ],
                      );
                    },
                  ),
          ),
          if (_replyTo != null || _editing != null)
            Container(
              margin: const EdgeInsets.fromLTRB(12, 6, 12, 0),
              padding: const EdgeInsets.fromLTRB(14, 8, 6, 8),
              decoration: BoxDecoration(
                color: theme.colorScheme.surface,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: theme.colorScheme.outline),
              ),
              child: Row(
                children: [
                  Icon(
                    _editing != null
                        ? Icons.edit_outlined
                        : Icons.reply_outlined,
                    size: 18,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      _editing != null
                          ? 'မက်ဆေ့ချ် ပြင်နေတယ်'
                          : (_replyTo!.preview.isEmpty
                                ? 'ပြန်ဖြေနေတယ်'
                                : _replyTo!.preview),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 13.5),
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close, size: 18),
                    onPressed: () => setState(() {
                      _replyTo = null;
                      _editing = null;
                      _composer.clear();
                    }),
                  ),
                ],
              ),
            ),
          _Composer(
            controller: _composer,
            sending: _sending,
            recording: _recording,
            recordSeconds: _recordSeconds,
            onSend: _send,
            onAttach: _showAttachSheet,
            onMic: _toggleRecord,
            onCancelRecord: _cancelRecord,
            onChanged: () {
              setState(() {});
              if (_composer.text.trim().isNotEmpty) tg.sendTyping(chat.id);
            },
          ),
        ],
      ),
    );
  }

  DateTime _dayOf(DateTime dt) => DateTime(dt.year, dt.month, dt.day);
}

class _DateSep extends StatelessWidget {
  final DateTime date;
  const _DateSep({required this.date});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final day = DateTime(date.year, date.month, date.day);
    final label = day == today
        ? 'ဒီနေ့'
        : day == today.subtract(const Duration(days: 1))
        ? 'မနေ့က'
        : '${date.day}/${date.month}/${date.year}';
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Center(
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 3),
          decoration: BoxDecoration(
            color: _bubbleIn(context),
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: theme.colorScheme.outline),
          ),
          child: Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ),
      ),
    );
  }
}

class _Bubble extends StatelessWidget {
  final TelegramService telegram;
  final TgChat chat;
  final TgMessage message;
  final bool grouped;
  final VoidCallback? onLongPress;
  final String? replyPreview;
  const _Bubble({
    required this.telegram,
    required this.chat,
    required this.message,
    required this.grouped,
    this.onLongPress,
    this.replyPreview,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final out = message.isOutgoing;
    final sender = (!out && chat.isGroup && message.senderUserId != 0)
        ? telegram.userById(message.senderUserId)
        : null;
    final radius = BorderRadius.only(
      topLeft: Radius.circular(!out && grouped ? 7 : 20),
      topRight: Radius.circular(out && grouped ? 7 : 20),
      bottomLeft: Radius.circular(out ? 20 : 7),
      bottomRight: Radius.circular(out ? 7 : 20),
    );
    final fg = out ? Colors.white : theme.colorScheme.onSurface;
    return Padding(
      padding: EdgeInsets.only(top: grouped ? 2 : 4),
      child: Row(
        mainAxisAlignment: out
            ? MainAxisAlignment.end
            : MainAxisAlignment.start,
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          if (!out && chat.isGroup) ...[
            SizedBox(
              width: 32,
              child: grouped
                  ? null
                  : GestureDetector(
                      onTap: sender == null
                          ? null
                          : () => openTgProfile(
                              context,
                              telegram,
                              user: sender,
                            ),
                      child: TgAvatar(
                        name: sender?.displayName ?? '?',
                        photoPath: sender?.photoPath,
                        miniThumb: sender?.miniThumb,
                        size: 32,
                      ),
                    ),
            ),
            const SizedBox(width: 7),
          ],
          Flexible(
            child: GestureDetector(
              onLongPress: onLongPress,
              child: Container(
              constraints: BoxConstraints(
                maxWidth: MediaQuery.of(context).size.width * 0.82,
              ),
              padding: const EdgeInsets.fromLTRB(13, 8, 13, 6),
              decoration: BoxDecoration(
                color: out ? _bubbleOut(context) : _bubbleIn(context),
                borderRadius: radius,
                border: out
                    ? null
                    : Border.all(color: theme.colorScheme.outline),
                boxShadow: const [
                  BoxShadow(
                    color: Color(0x0F000000),
                    blurRadius: 3,
                    offset: Offset(0, 1),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (sender != null && !grouped)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 2),
                      child: Text(
                        sender.displayName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w600,
                          color: theme.colorScheme.primary,
                        ),
                      ),
                    ),
                  if (replyPreview != null && replyPreview!.isNotEmpty)
                    Container(
                      margin: const EdgeInsets.only(bottom: 6),
                      padding: const EdgeInsets.fromLTRB(8, 4, 8, 4),
                      decoration: BoxDecoration(
                        color: fg.withValues(alpha: 0.08),
                        borderRadius: BorderRadius.circular(8),
                        border: Border(
                          left: BorderSide(
                            color: theme.colorScheme.primary,
                            width: 3,
                          ),
                        ),
                      ),
                      child: Text(
                        replyPreview!,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 13.5, color: fg),
                      ),
                    ),
                  if (message.photoFileId != null)
                    _MessagePhoto(telegram: telegram, message: message),
                  if (message.mediaKind == 'voice' ||
                      message.mediaKind == 'audio')
                    _VoiceBubble(
                      telegram: telegram,
                      message: message,
                      fg: fg,
                    ),
                  if (message.mediaKind == 'document' ||
                      message.mediaKind == 'video' ||
                      message.mediaKind == 'animation')
                    _FileBubble(
                      telegram: telegram,
                      message: message,
                      fg: fg,
                    ),
                  if (message.bubbleText.isNotEmpty &&
                      message.mediaKind != 'voice' &&
                      message.mediaKind != 'audio' &&
                      message.mediaKind != 'document' &&
                      message.mediaKind != 'poll' &&
                      message.mediaKind != 'video')
                    SelectableText.rich(
                      _formattedSpan(message, fg, telegram),
                    ),
                  if (message.text.isNotEmpty &&
                      (message.mediaKind == 'document' ||
                          message.mediaKind == 'video' ||
                          message.mediaKind == 'voice' ||
                          message.mediaKind == 'audio'))
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: SelectableText(
                        message.text,
                        style: TextStyle(
                          fontSize: 16,
                          height: 1.65,
                          color: fg,
                        ),
                      ),
                    ),
                  if (message.mediaKind == 'sticker' &&
                      message.mediaFileId != null)
                    SizedBox(
                      width: 160,
                      height: 160,
                      child: _RemoteThumb(
                        telegram: telegram,
                        fileId: message.mediaFileId!,
                        fallback: message.mediaLabel,
                      ),
                    ),
                  if (message.mediaKind == 'location')
                    InkWell(
                      onTap: () => launchUrl(
                        Uri.parse(
                          'https://maps.google.com/?q=${message.latitude},${message.longitude}',
                        ),
                        mode: LaunchMode.externalApplication,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.location_on_outlined, color: fg),
                          const SizedBox(width: 8),
                          Text(
                            'တည်နေရာ ကြည့်မယ်',
                            style: TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w600,
                              color: fg,
                            ),
                          ),
                        ],
                      ),
                    ),
                  if (message.mediaKind == 'poll')
                    _PollBubble(
                      telegram: telegram,
                      chat: chat,
                      message: message,
                      fg: fg,
                    ),
                  if (message.inlineKeyboard.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Column(
                        children: [
                          for (final row in message.inlineKeyboard)
                            Row(
                              children: [
                                for (final btn in row)
                                  Expanded(
                                    child: Padding(
                                      padding: const EdgeInsets.all(2),
                                      child: OutlinedButton(
                                        onPressed: () async {
                                          if (btn.kind ==
                                                  'inlineKeyboardButtonTypeUrl' &&
                                              btn.data.isNotEmpty) {
                                            await launchUrl(
                                              Uri.parse(btn.data),
                                              mode: LaunchMode
                                                  .externalApplication,
                                            );
                                          } else {
                                            try {
                                              await telegram.answerCallback(
                                                chat.id,
                                                message.id,
                                                btn.data,
                                              );
                                            } catch (_) {}
                                          }
                                        },
                                        child: Text(
                                          btn.text,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                        ],
                      ),
                    ),
                  if (message.reactions.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        children: [
                          for (final r in message.reactions)
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 2,
                              ),
                              decoration: BoxDecoration(
                                color: r.chosen
                                    ? theme.colorScheme.primary.withValues(
                                        alpha: 0.25,
                                      )
                                    : fg.withValues(alpha: 0.08),
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: Text(
                                '${r.emoji} ${r.count}',
                                style: TextStyle(fontSize: 13, color: fg),
                              ),
                            ),
                        ],
                      ),
                    ),
                  const SizedBox(height: 2),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (message.viewCount > 0) ...[
                        Icon(
                          Icons.visibility_outlined,
                          size: 13,
                          color: out
                              ? Colors.white.withValues(alpha: 0.75)
                              : theme.colorScheme.onSurfaceVariant,
                        ),
                        const SizedBox(width: 3),
                        Text(
                          '${message.viewCount}',
                          style: TextStyle(
                            fontSize: 11.5,
                            color: out
                                ? Colors.white.withValues(alpha: 0.75)
                                : theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                        const SizedBox(width: 6),
                      ],
                      if (message.editDate > 0)
                        Text(
                          'ပြင်ထားတယ် ',
                          style: TextStyle(
                            fontSize: 11.5,
                            color: out
                                ? Colors.white.withValues(alpha: 0.75)
                                : theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      Text(
                        '${message.dateTime.hour.toString().padLeft(2, '0')}:'
                        '${message.dateTime.minute.toString().padLeft(2, '0')}',
                        style: TextStyle(
                          fontSize: 11.5,
                          color: out
                              ? Colors.white.withValues(alpha: 0.75)
                              : theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                      if (out) ...[
                        const SizedBox(width: 4),
                        Icon(
                          message.sendFailed
                              ? Icons.error_outline
                              : message.sending
                              ? Icons.schedule
                              : Icons.done_all,
                          size: 14,
                          color: message.sendFailed
                              ? const Color(0xFFFF9D97)
                              : Colors.white.withValues(alpha: 0.85),
                        ),
                      ],
                    ],
                  ),
                ],
              ),
            ),
          ),
          ),
        ],
      ),
    );
  }
}

class _MessagePhoto extends StatefulWidget {
  final TelegramService telegram;
  final TgMessage message;
  const _MessagePhoto({required this.telegram, required this.message});

  @override
  State<_MessagePhoto> createState() => _MessagePhotoState();
}

class _MessagePhotoState extends State<_MessagePhoto> {
  bool _downloading = false;

  @override
  Widget build(BuildContext context) {
    final msg = widget.message;
    Widget child;
    if (msg.photoPath != null && msg.photoPath!.isNotEmpty) {
      child = Image.file(
        File(msg.photoPath!),
        fit: BoxFit.cover,
        errorBuilder: (_, __, ___) => _placeholder(context),
      );
    } else if (msg.miniThumb != null) {
      child = Stack(
        alignment: Alignment.center,
        children: [
          Image.memory(
            msg.miniThumb!,
            fit: BoxFit.cover,
            width: 240,
            height: 180,
            errorBuilder: (_, __, ___) => _placeholder(context),
          ),
          _downloadButton(),
        ],
      );
    } else {
      child = Stack(
        alignment: Alignment.center,
        children: [_placeholder(context), _downloadButton()],
      );
    }
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: GestureDetector(
        onTap: msg.photoPath == null
            ? null
            : () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => Scaffold(
                    backgroundColor: Colors.black,
                    appBar: AppBar(backgroundColor: Colors.black),
                    body: Center(
                      child: InteractiveViewer(
                        child: Image.file(File(msg.photoPath!)),
                      ),
                    ),
                  ),
                ),
              ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(14),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 280, maxHeight: 320),
            child: child,
          ),
        ),
      ),
    );
  }

  Widget _placeholder(BuildContext context) => Container(
    width: 240,
    height: 180,
    color: Theme.of(context).colorScheme.surfaceContainerHighest,
    alignment: Alignment.center,
    child: const Icon(Icons.image_outlined, size: 36),
  );

  Widget _downloadButton() => Material(
    color: Colors.black.withValues(alpha: 0.45),
    shape: const CircleBorder(),
    child: IconButton(
      icon: _downloading
          ? const SizedBox(
              width: 20,
              height: 20,
              child: CircularProgressIndicator(
                strokeWidth: 2,
                color: Colors.white,
              ),
            )
          : const Icon(Icons.download, color: Colors.white),
      onPressed: _downloading
          ? null
          : () async {
              setState(() => _downloading = true);
              final path = await widget.telegram.downloadFile(
                widget.message.photoFileId!,
              );
              if (!mounted) return;
              setState(() {
                _downloading = false;
                if (path != null) widget.message.photoPath = path;
              });
            },
    ),
  );
}

class _Composer extends StatelessWidget {
  final TextEditingController controller;
  final bool sending;
  final bool recording;
  final int recordSeconds;
  final VoidCallback onSend;
  final VoidCallback onAttach;
  final VoidCallback onMic;
  final VoidCallback onCancelRecord;
  final VoidCallback onChanged;
  const _Composer({
    required this.controller,
    required this.sending,
    this.recording = false,
    this.recordSeconds = 0,
    required this.onSend,
    required this.onAttach,
    required this.onMic,
    required this.onCancelRecord,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final dark = theme.brightness == Brightness.dark;
    final hasText = controller.text.trim().isNotEmpty;
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(28),
          child: BackdropFilter(
            filter: ImageFilter.blur(sigmaX: 24, sigmaY: 24),
            child: Container(
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                color: (dark ? const Color(0xFF242426) : Colors.white)
                    .withValues(alpha: 0.88),
                borderRadius: BorderRadius.circular(28),
                border: Border.all(color: theme.colorScheme.outline),
              ),
              child: recording
                  ? Row(
                      children: [
                        IconButton(
                          icon: const Icon(
                            Icons.delete_outline,
                            color: XColors.danger,
                          ),
                          tooltip: 'ဖျက်မယ်',
                          onPressed: onCancelRecord,
                        ),
                        const Icon(
                          Icons.fiber_manual_record,
                          color: XColors.danger,
                          size: 14,
                        ),
                        const SizedBox(width: 8),
                        Text(
                          'အသံ သွင်းနေတယ် '
                          '${(recordSeconds ~/ 60).toString().padLeft(2, '0')}:'
                          '${(recordSeconds % 60).toString().padLeft(2, '0')}',
                          style: const TextStyle(fontSize: 15),
                        ),
                        const Spacer(),
                        Material(
                          color: theme.colorScheme.primary,
                          shape: const CircleBorder(),
                          child: IconButton(
                            icon: Icon(
                              Icons.arrow_upward,
                              color: theme.colorScheme.onPrimary,
                            ),
                            tooltip: 'ပို့မယ်',
                            onPressed: onMic,
                          ),
                        ),
                      ],
                    )
                  : Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  IconButton(
                    icon: const Icon(Icons.attach_file, size: 22),
                    tooltip: 'ဖိုင်/ဓာတ်ပုံ ပူးတွဲမယ်',
                    onPressed: onAttach,
                  ),
                  Expanded(
                    child: TextField(
                      controller: controller,
                      minLines: 1,
                      maxLines: 5,
                      onChanged: (_) => onChanged(),
                      decoration: const InputDecoration(
                        hintText: 'စာ ရိုက်ပါ…',
                        filled: false,
                        isDense: true,
                        contentPadding: EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 11,
                        ),
                        border: InputBorder.none,
                        enabledBorder: InputBorder.none,
                        focusedBorder: InputBorder.none,
                      ),
                      style: const TextStyle(fontSize: 16.5, height: 1.55),
                    ),
                  ),
                  Material(
                    color: theme.colorScheme.primary.withValues(
                      alpha: sending ? 0.35 : 1,
                    ),
                    shape: const CircleBorder(),
                    child: IconButton(
                      icon: sending
                          ? SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: theme.colorScheme.onPrimary,
                              ),
                            )
                          : Icon(
                              hasText ? Icons.arrow_upward : Icons.mic_none,
                              color: theme.colorScheme.onPrimary,
                            ),
                      tooltip: hasText ? 'ပို့မယ်' : 'အသံ သွင်းမယ်',
                      onPressed: sending
                          ? null
                          : (hasText ? onSend : onMic),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Contacts tab
// ---------------------------------------------------------------------------
class TelegramContactsTab extends StatefulWidget {
  final TelegramService telegram;
  final bool showBack;
  const TelegramContactsTab({
    super.key,
    required this.telegram,
    this.showBack = false,
  });

  @override
  State<TelegramContactsTab> createState() => _TelegramContactsTabState();
}

class _TelegramContactsTabState extends State<TelegramContactsTab> {
  String _query = '';
  TelegramService get tg => widget.telegram;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: tg,
      builder: (context, _) {
        final theme = Theme.of(context);
        if (!tg.isReady) {
          return Column(
            children: [
              FrostedHeader(
                title: 'အဆက်အသွယ်',
                leading: widget.showBack
                    ? IconButton(
                        icon: const Icon(Icons.arrow_back, size: 22),
                        onPressed: () => Navigator.of(context).pop(),
                      )
                    : null,
              ),
              Expanded(
                child: Center(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(32, 24, 32, 96),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.contacts_outlined,
                          size: 52,
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                        const SizedBox(height: 14),
                        Text(
                          'အဆက်အသွယ် မရှိသေးပါ',
                          style: theme.textTheme.titleMedium,
                        ),
                        const SizedBox(height: 6),
                        Text(
                          'Telegram ဝင်ပြီးမှ အဆက်အသွယ်တွေ ပေါ်လာပါမယ်။ '
                          'Chat များ tab ကနေ ဝင်ပါ။',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          );
        }
        var contacts = tg.contacts;
        if (_query.isNotEmpty) {
          final q = _query.toLowerCase();
          contacts = contacts
              .where(
                (u) =>
                    u.displayName.toLowerCase().contains(q) ||
                    u.username.toLowerCase().contains(q),
              )
              .toList();
        }
        return Column(
          children: [
            FrostedHeader(
              title: 'အဆက်အသွယ်',
              leading: widget.showBack
                  ? IconButton(
                      icon: const Icon(Icons.arrow_back, size: 22),
                      onPressed: () => Navigator.of(context).pop(),
                    )
                  : null,
              actions: [
                IconButton(
                  icon: const Icon(Icons.person_add_alt_outlined, size: 22),
                  tooltip: 'အဆက်အသွယ် အသစ်',
                  onPressed: () => showAddContactSheet(context, tg),
                ),
                IconButton(
                  icon: const Icon(Icons.refresh, size: 21),
                  tooltip: 'ပြန်တင်မယ်',
                  onPressed: tg.loadContacts,
                ),
              ],
              bottom: Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
                child: TextField(
                  onChanged: (v) => setState(() => _query = v.trim()),
                  decoration: const InputDecoration(
                    hintText: 'အဆက်အသွယ် ရှာမယ်',
                    prefixIcon: Icon(Icons.search, size: 20),
                    isDense: true,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.all(Radius.circular(999)),
                      borderSide: BorderSide.none,
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.all(Radius.circular(999)),
                      borderSide: BorderSide.none,
                    ),
                    focusedBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.all(Radius.circular(999)),
                      borderSide: BorderSide.none,
                    ),
                  ),
                ),
              ),
            ),
            Expanded(
              child: tg.contactsLoading && contacts.isEmpty
                  ? const Center(child: CircularProgressIndicator())
                  : contacts.isEmpty
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(32, 24, 32, 96),
                        child: Text(
                          _query.isNotEmpty
                              ? '"$_query" နဲ့ ကိုက်သူ မတွေ့ပါ'
                              : 'Telegram အဆက်အသွယ် မရှိသေးပါ',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: tg.loadContacts,
                      child: ListView.builder(
                        padding: EdgeInsets.only(
                          bottom: widget.showBack ? 24 : 168,
                        ),
                        itemCount: contacts.length,
                        itemBuilder: (context, i) {
                          final user = contacts[i];
                          return InkWell(
                            onTap: () async {
                              try {
                                final chat = await tg.createPrivateChat(
                                  user.id,
                                );
                                if (!context.mounted) return;
                                await Navigator.of(context).push(
                                  MaterialPageRoute<void>(
                                    builder: (_) => TelegramChatScreen(
                                      telegram: tg,
                                      chat: chat,
                                    ),
                                  ),
                                );
                              } catch (e) {
                                if (context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(
                                      content: Text(
                                        e is TgException ? e.burmese : '$e',
                                      ),
                                    ),
                                  );
                                }
                              }
                            },
                            child: Container(
                              constraints: const BoxConstraints(minHeight: 68),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 16,
                                vertical: 9,
                              ),
                              decoration: i > 0
                                  ? BoxDecoration(
                                      border: Border(
                                        top: BorderSide(
                                          color: theme.colorScheme.outline,
                                        ),
                                      ),
                                    )
                                  : null,
                              child: Row(
                                children: [
                                  TgAvatar(
                                    name: user.displayName,
                                    photoPath: user.photoPath,
                                    miniThumb: user.miniThumb,
                                    online: user.isOnline,
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      mainAxisAlignment:
                                          MainAxisAlignment.center,
                                      children: [
                                        Text(
                                          user.displayName,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(
                                            fontSize: 16,
                                            height: 1.5,
                                            fontWeight: FontWeight.w600,
                                          ),
                                        ),
                                        Text(
                                          user.isOnline
                                              ? 'အွန်လိုင်း ရှိနေပါတယ်'
                                              : user.username.isNotEmpty
                                              ? '@${user.username}'
                                              : user.phoneNumber,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            fontSize: 14,
                                            height: 1.55,
                                            color: user.isOnline
                                                ? theme.colorScheme.primary
                                                : theme
                                                      .colorScheme
                                                      .onSurfaceVariant,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
                    ),
            ),
          ],
        );
      },
    );
  }
}

/// Compose FAB action (webapp fab-compose): new chat by @username search.
Future<void> showNewChatSheet(BuildContext context, TelegramService tg) async {
  final controller = TextEditingController();
  var busy = false;
  String? error;
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setSheetState) => SafeArea(
        child: Padding(
          padding: EdgeInsets.fromLTRB(
            20,
            20,
            20,
            20 + MediaQuery.of(ctx).viewInsets.bottom,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('Chat အသစ်', style: Theme.of(ctx).textTheme.titleMedium),
              const SizedBox(height: 6),
              Text(
                '@username နဲ့ ရှာပြီး chat စပါ။ အဆက်အသွယ်ထဲကလည်း ရွေးနိုင်ပါတယ်။',
                style: TextStyle(
                  color: Theme.of(ctx).colorScheme.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: controller,
                decoration: const InputDecoration(
                  labelText: '@username',
                  hintText: '@example',
                ),
              ),
              if (error != null) ...[
                const SizedBox(height: 10),
                Text(error!, style: const TextStyle(color: XColors.danger)),
              ],
              const SizedBox(height: 16),
              FilledButton(
                onPressed: busy
                    ? null
                    : () async {
                        setSheetState(() {
                          busy = true;
                          error = null;
                        });
                        try {
                          final chat = await tg.searchPublicChat(
                            controller.text.trim(),
                          );
                          if (chat == null)
                            throw const TgException(404, 'NOT_FOUND');
                          if (!ctx.mounted) return;
                          Navigator.pop(ctx);
                          await Navigator.of(context).push(
                            MaterialPageRoute<void>(
                              builder: (_) =>
                                  TelegramChatScreen(telegram: tg, chat: chat),
                            ),
                          );
                        } catch (e) {
                          setSheetState(() {
                            busy = false;
                            error = e is TgException
                                ? (e.code == 404
                                      ? 'ဒီ @username ကို မတွေ့ပါ။'
                                      : e.burmese)
                                : '$e';
                          });
                        }
                      },
                child: Text(busy ? 'ရှာနေပါတယ်…' : 'ရှာပြီး chat စမယ်'),
              ),
            ],
          ),
        ),
      ),
    ),
  );
  controller.dispose();
}

// ---------------------------------------------------------------------------
// News tab: feed of latest posts from subscribed channels (real TDLib
// channel history), tap a post to open that channel chat.
// ---------------------------------------------------------------------------
class TelegramNewsTab extends StatefulWidget {
  final TelegramService telegram;
  const TelegramNewsTab({super.key, required this.telegram});

  @override
  State<TelegramNewsTab> createState() => _TelegramNewsTabState();
}

class _TelegramNewsTabState extends State<TelegramNewsTab> {
  List<TgFeedItem> _items = const [];
  bool _loading = false;
  bool _loadedOnce = false;
  String? _error;
  StreamSubscription<TgMessage>? _newSub;
  // Official-Telegram News layout: For you | Added segmented pill.
  bool _addedTab = false;
  String _query = '';
  List<int> _addedIds = const [];

  TelegramService get tg => widget.telegram;

  @override
  void initState() {
    super.initState();
    _addedIds = Store.newsAddedChannelIds;
    tg.addListener(_onTelegramChanged);
    _newSub = tg.newMessages.listen((msg) {
      final channel = tg.chatById(msg.chatId);
      if (!mounted || channel == null || !channel.isChannel) return;
      if (_addedTab && !_addedIds.contains(msg.chatId)) return;
      if (msg.preview.isEmpty && msg.photoFileId == null) return;
      setState(() {
        _items = [
          TgFeedItem(channel: channel, message: msg),
          ..._items.where(
            (i) => !(i.channel.id == msg.chatId && i.message.id == msg.id),
          ),
        ];
      });
    });
    if (tg.isReady) _refresh();
  }

  @override
  void dispose() {
    tg.removeListener(_onTelegramChanged);
    _newSub?.cancel();
    super.dispose();
  }

  void _onTelegramChanged() {
    if (tg.isReady && !_loadedOnce && !_loading) _refresh();
  }

  Future<void> _refresh() async {
    if (_loading) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      var items = await tg.fetchNewsFeed(
        onlyChannelIds: _addedTab ? _addedIds : null,
      );
      if (!_addedTab) {
        // For you discovery: popular posts from recommended channels the
        // user has not subscribed to, mixed after subscribed posts.
        final discovery = await tg.discoveryPosts();
        if (discovery.isNotEmpty) {
          final known = items
              .map((i) => '${i.channel.id}:${i.message.id}')
              .toSet();
          items = [
            ...items,
            ...discovery.where(
              (i) => !known.contains('${i.channel.id}:${i.message.id}'),
            ),
          ];
        }
      }
      if (!mounted) return;
      setState(() {
        _items = items;
        _loadedOnce = true;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e is TgException ? e.burmese : '$e');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _switchTab(bool added) {
    if (_addedTab == added) return;
    setState(() {
      _addedTab = added;
      _items = const [];
      _loadedOnce = false;
    });
    _refresh();
  }

  /// Filter/settings icon: manage which channels are in "Added".
  void _manageAdded() {
    final selected = _addedIds.toSet();
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => SafeArea(
          child: SizedBox(
            height: MediaQuery.of(ctx).size.height * 0.75,
            child: Column(
              children: [
                const Padding(
                  padding: EdgeInsets.fromLTRB(16, 16, 16, 4),
                  child: Text(
                    'Added ထဲ ထည့်မယ့် ချန်နယ်များ',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                  ),
                ),
                const Padding(
                  padding: EdgeInsets.fromLTRB(16, 0, 16, 8),
                  child: Text(
                    'ရွေးထားတဲ့ ချန်နယ်တွေရဲ့ post တွေပဲ Added tab မှာ ပေါ်ပါမယ်။',
                    style: TextStyle(fontSize: 13),
                  ),
                ),
                Expanded(
                  child: tg.channels.isEmpty
                      ? const Center(
                          child: Text('Subscribe လုပ်ထားတဲ့ ချန်နယ် မရှိသေးပါ'),
                        )
                      : ListView.builder(
                          itemCount: tg.channels.length,
                          itemBuilder: (c, i) {
                            final channel = tg.channels[i];
                            final on = selected.contains(channel.id);
                            return CheckboxListTile(
                              value: on,
                              onChanged: (v) => setSheet(() {
                                if (v == true) {
                                  selected.add(channel.id);
                                } else {
                                  selected.remove(channel.id);
                                }
                              }),
                              secondary: TgAvatar(
                                name: channel.title,
                                photoPath: channel.photoPath,
                                miniThumb: channel.miniThumb,
                                size: 40,
                              ),
                              title: Text(
                                channel.title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            );
                          },
                        ),
                ),
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: () async {
                        Navigator.pop(ctx);
                        final ids = selected.toList();
                        await Store.setNewsAddedChannelIds(ids);
                        if (!mounted) return;
                        setState(() => _addedIds = ids);
                        if (_addedTab) _refresh();
                      },
                      child: const Text('သိမ်းမယ်'),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: tg,
      builder: (context, _) {
        final theme = Theme.of(context);
        return Column(
          children: [
            // Top row like official Telegram News: filter icon left,
            // center segmented pill For you | Added, expand icon right.
            SafeArea(
              bottom: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(8, 6, 8, 4),
                child: Row(
                  children: [
                    IconButton(
                      icon: const Icon(Icons.tune, size: 22),
                      tooltip: 'Added ချန်နယ်များ စီမံမယ်',
                      onPressed: tg.isReady ? _manageAdded : null,
                    ),
                    Expanded(
                      child: Center(
                        child: Container(
                          padding: const EdgeInsets.all(3),
                          decoration: BoxDecoration(
                            color: theme.colorScheme.surfaceContainerHighest,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              _NewsSegment(
                                label: 'For you',
                                active: !_addedTab,
                                onTap: () => _switchTab(false),
                              ),
                              _NewsSegment(
                                label: 'Added',
                                active: _addedTab,
                                onTap: () => _switchTab(true),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.open_in_full, size: 20),
                      tooltip: 'အပြည့်အဝ ကြည့်မယ်',
                      onPressed: () => Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => _NewsFullscreen(telegram: tg),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            // Search pill
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
              child: TextField(
                onChanged: (v) => setState(() => _query = v.trim()),
                decoration: const InputDecoration(
                  hintText: 'Search',
                  prefixIcon: Icon(Icons.search, size: 20),
                  isDense: true,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.all(Radius.circular(999)),
                    borderSide: BorderSide.none,
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.all(Radius.circular(999)),
                    borderSide: BorderSide.none,
                  ),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.all(Radius.circular(999)),
                    borderSide: BorderSide.none,
                  ),
                ),
              ),
            ),
            Expanded(child: _body(context, theme)),
          ],
        );
      },
    );
  }

  List<TgFeedItem> get _visibleItems {
    if (_query.isEmpty) return _items;
    final q = _query.toLowerCase();
    return _items
        .where(
          (i) =>
              i.channel.title.toLowerCase().contains(q) ||
              i.message.preview.toLowerCase().contains(q),
        )
        .toList();
  }

  Widget _body(BuildContext context, ThemeData theme) {
    if (!tg.isReady) {
      return _newsEmpty(
        context,
        icon: Icons.newspaper_outlined,
        title: 'News မပေါ်သေးပါ',
        body:
            'Telegram ဝင်ပြီးမှ ကိုယ် subscribe လုပ်ထားတဲ့ ချန်နယ်တွေရဲ့ '
            'post တွေ ဒီမှာ ပေါ်လာပါမယ်။ Chat tab ကနေ ဝင်ပါ။',
      );
    }
    if (_loading && _items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error != null && _items.isEmpty) {
      return _newsEmpty(
        context,
        icon: Icons.error_outline,
        title: 'News တင်လို့ မရပါ',
        body: _error!,
        actionLabel: 'ထပ်စမ်းမယ်',
        onAction: _refresh,
      );
    }
    if (_addedTab && _addedIds.isEmpty) {
      return _newsEmpty(
        context,
        icon: Icons.playlist_add_outlined,
        title: 'Added ထဲ ချန်နယ် မထည့်ရသေးပါ',
        body: 'အပေါ်ဘယ်ဘက်က filter icon ကို နှိပ်ပြီး ချန်နယ်တွေ ရွေးထည့်ပါ။',
        actionLabel: 'ချန်နယ် ရွေးမယ်',
        onAction: _manageAdded,
      );
    }
    final items = _visibleItems;
    if (items.isEmpty) {
      return _newsEmpty(
        context,
        icon: Icons.newspaper_outlined,
        title: _query.isNotEmpty
            ? '"$_query" နဲ့ ကိုက်တဲ့ post မတွေ့ပါ'
            : tg.channels.isEmpty
            ? 'Subscribe လုပ်ထားတဲ့ ချန်နယ် မရှိသေးပါ'
            : 'Post အသစ် မရှိသေးပါ',
        body: tg.channels.isEmpty
            ? 'ချန်နယ်တစ်ခု join လိုက်ရင် အဲဒီ post တွေ ဒီ News feed မှာ ပေါ်လာပါမယ်။'
            : 'ချန်နယ်တွေ post အသစ် တင်ရင် ဒီမှာ ပေါ်လာပါမယ်။',
        actionLabel: 'ပြန်စစ်မယ်',
        onAction: _refresh,
      );
    }
    return RefreshIndicator(
      onRefresh: _refresh,
      child: ListView.builder(
        padding: const EdgeInsets.only(bottom: 168),
        itemCount: items.length,
        itemBuilder: (context, i) => _NewsPost(
          telegram: tg,
          item: items[i],
          showDivider: i > 0,
        ),
      ),
    );
  }

  Widget _newsEmpty(
    BuildContext context, {
    required IconData icon,
    required String title,
    required String body,
    String? actionLabel,
    VoidCallback? onAction,
  }) {
    final theme = Theme.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(32, 24, 32, 96),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 52, color: theme.colorScheme.onSurfaceVariant),
            const SizedBox(height: 14),
            Text(
              title,
              textAlign: TextAlign.center,
              style: theme.textTheme.titleMedium,
            ),
            const SizedBox(height: 6),
            Text(
              body,
              textAlign: TextAlign.center,
              style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
            ),
            if (actionLabel != null && onAction != null) ...[
              const SizedBox(height: 16),
              FilledButton(onPressed: onAction, child: Text(actionLabel)),
            ],
          ],
        ),
      ),
    );
  }
}

class _NewsSegment extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;
  const _NewsSegment({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return InkWell(
      borderRadius: BorderRadius.circular(999),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 7),
        decoration: BoxDecoration(
          color: active
              ? theme.colorScheme.surface
              : Colors.transparent,
          borderRadius: BorderRadius.circular(999),
          boxShadow: active
              ? const [
                  BoxShadow(
                    color: Color(0x1A000000),
                    blurRadius: 6,
                    offset: Offset(0, 1),
                  ),
                ]
              : null,
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 14.5,
            fontWeight: active ? FontWeight.w700 : FontWeight.w500,
            color: active
                ? theme.colorScheme.onSurface
                : theme.colorScheme.onSurfaceVariant,
          ),
        ),
      ),
    );
  }
}

/// One News post, official-Telegram layout in X Chat neutral palette:
/// channel avatar + colored channel name, right views eye + time,
/// post text with Show more, media below text, divider between posts.
class _NewsPost extends StatefulWidget {
  final TelegramService telegram;
  final TgFeedItem item;
  final bool showDivider;
  const _NewsPost({
    required this.telegram,
    required this.item,
    required this.showDivider,
  });

  @override
  State<_NewsPost> createState() => _NewsPostState();
}

class _NewsPostState extends State<_NewsPost> {
  bool _expanded = false;

  static const _nameColors = [
    Color(0xFF5B7A8C),
    Color(0xFF7A8B6F),
    Color(0xFF8C6F5B),
    Color(0xFF6F7A8B),
    Color(0xFF7A6F8B),
    Color(0xFF5B8C7A),
    Color(0xFF8B7A5B),
  ];

  String _views(int n) {
    if (n >= 1000000) return '${(n / 1000000).toStringAsFixed(1)}M';
    if (n >= 1000) return '${(n / 1000).toStringAsFixed(1)}K';
    return '$n';
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final channel = widget.item.channel;
    final msg = widget.item.message;
    final nameColor =
        _nameColors[channel.id.abs() % _nameColors.length];
    final text = msg.preview;
    final longText = text.length > 280;
    return Container(
      decoration: widget.showDivider
          ? BoxDecoration(
              border: Border(
                top: BorderSide(
                  color: theme.colorScheme.outline,
                  width: 6,
                ),
              ),
            )
          : null,
      child: InkWell(
        onTap: () => Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => TelegramChatScreen(
              telegram: widget.telegram,
              chat: channel,
            ),
          ),
        ),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  GestureDetector(
                    onTap: () => openTgProfile(
                      context,
                      widget.telegram,
                      chat: channel,
                    ),
                    child: TgAvatar(
                      name: channel.title,
                      photoPath: channel.photoPath,
                      miniThumb: channel.miniThumb,
                      size: 42,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      channel.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 15.5,
                        fontWeight: FontWeight.w700,
                        height: 1.45,
                        color: nameColor,
                      ),
                    ),
                  ),
                  if (msg.viewCount > 0) ...[
                    Icon(
                      Icons.visibility_outlined,
                      size: 16,
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                    const SizedBox(width: 4),
                    Text(
                      _views(msg.viewCount),
                      style: TextStyle(
                        fontSize: 13,
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(width: 10),
                  ],
                  Text(
                    _fmtTime(msg.dateTime),
                    style: TextStyle(
                      fontSize: 13,
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
              if (text.isNotEmpty) ...[
                const SizedBox(height: 10),
                Text(
                  text,
                  maxLines: _expanded ? null : 6,
                  overflow: _expanded
                      ? TextOverflow.visible
                      : TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 15.5, height: 1.65),
                ),
                if (longText)
                  InkWell(
                    onTap: () => setState(() => _expanded = !_expanded),
                    child: Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        _expanded ? 'Show less' : 'Show more',
                        style: TextStyle(
                          fontSize: 14.5,
                          fontWeight: FontWeight.w600,
                          color: theme.colorScheme.primary,
                        ),
                      ),
                    ),
                  ),
              ],
              if (msg.photoFileId != null) ...[
                const SizedBox(height: 10),
                _MessagePhoto(telegram: widget.telegram, message: msg),
              ],
              const SizedBox(height: 10),
              Row(
                children: [
                  InkWell(
                    borderRadius: BorderRadius.circular(999),
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => _CommentsScreen(
                          telegram: widget.telegram,
                          channel: channel,
                          message: msg,
                        ),
                      ),
                    ),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 6,
                      ),
                      decoration: BoxDecoration(
                        color: theme.colorScheme.surfaceContainerHighest,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.mode_comment_outlined,
                            size: 17,
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                          const SizedBox(width: 6),
                          Text(
                            msg.replyCount > 0
                                ? '${msg.replyCount}'
                                : 'Comment',
                            style: TextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w600,
                              color: theme.colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
              if (msg.reactions.isNotEmpty) ...[
                const SizedBox(height: 10),
                Wrap(
                  spacing: 6,
                  children: [
                    for (final r in msg.reactions)
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: theme.colorScheme.surfaceContainerHighest,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          '${r.emoji} ${r.count}',
                          style: const TextStyle(fontSize: 13),
                        ),
                      ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Contacts as a pushed screen (bottom nav no longer has a Contacts tab).
Future<void> openContactsScreen(
  BuildContext context,
  TelegramService tg,
) async {
  await Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) =>
          Scaffold(body: TelegramContactsTab(telegram: tg, showBack: true)),
    ),
  );
}

// ---------------------------------------------------------------------------
// + FAB menu sheet: New Channel / New Group / Add Contact / New Chat /
// Contacts — circular thin-icon rows, frosted neutral sheet like webapp.
// ---------------------------------------------------------------------------
Future<void> showCreateMenuSheet(
  BuildContext context,
  TelegramService tg,
) async {
  await showModalBottomSheet<void>(
    context: context,
    backgroundColor: Colors.transparent,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
    ),
    builder: (ctx) {
      final theme = Theme.of(ctx);
      final dark = theme.brightness == Brightness.dark;
      Widget row(
        IconData icon,
        String title,
        String subtitle,
        VoidCallback onTap,
      ) {
        return InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: () {
            Navigator.pop(ctx);
            onTap();
          },
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 9),
            child: Row(
              children: [
                Container(
                  width: 48,
                  height: 48,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: theme.colorScheme.primary.withValues(alpha: 0.13),
                    border: Border.all(color: theme.colorScheme.outline),
                  ),
                  child: Icon(icon, size: 23, color: theme.colorScheme.primary),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w600,
                          height: 1.45,
                        ),
                      ),
                      Text(
                        subtitle,
                        style: TextStyle(
                          fontSize: 13.5,
                          height: 1.5,
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
                Icon(
                  Icons.chevron_right,
                  size: 20,
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ],
            ),
          ),
        );
      }

      return ClipRRect(
        borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
        child: BackdropFilter(
          filter: ImageFilter.blur(sigmaX: 24, sigmaY: 24),
          child: Container(
            decoration: BoxDecoration(
              color: (dark ? const Color(0xFF242426) : Colors.white).withValues(
                alpha: 0.92,
              ),
              borderRadius: const BorderRadius.vertical(
                top: Radius.circular(28),
              ),
              border: Border.all(color: theme.colorScheme.outline),
            ),
            child: SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Center(
                      child: Container(
                        width: 40,
                        height: 5,
                        decoration: BoxDecoration(
                          color: theme.colorScheme.outline,
                          borderRadius: BorderRadius.circular(999),
                        ),
                      ),
                    ),
                    const SizedBox(height: 14),
                    Text('အသစ် ဖန်တီးမယ်', style: theme.textTheme.titleMedium),
                    const SizedBox(height: 8),
                    row(
                      Icons.campaign_outlined,
                      'ချန်နယ် အသစ်',
                      'New Channel — ကိုယ်ပိုင် ချန်နယ် ဖွင့်မယ်',
                      () => showCreateChannelSheet(context, tg),
                    ),
                    row(
                      Icons.group_add_outlined,
                      'အုပ်စု အသစ်',
                      'New Group — အဖွဲ့ဝင် ရွေးပြီး အုပ်စု ဖွဲ့မယ်',
                      () => showCreateGroupSheet(context, tg),
                    ),
                    row(
                      Icons.person_add_alt_outlined,
                      'အဆက်အသွယ် အသစ်',
                      'Add Contact — ဖုန်းနံပါတ်နဲ့ ထည့်မယ်',
                      () => showAddContactSheet(context, tg),
                    ),
                    row(
                      Icons.chat_bubble_outline,
                      'Chat အသစ်',
                      'New Chat — @username နဲ့ ရှာပြီး စမယ်',
                      () => showNewChatSheet(context, tg),
                    ),
                    row(
                      Icons.contacts_outlined,
                      'အဆက်အသွယ်',
                      'Contacts — အဆက်အသွယ် စာရင်း ကြည့်မယ်',
                      () => openContactsScreen(context, tg),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    },
  );
}

Widget _sheetShell(
  BuildContext ctx, {
  required String title,
  required String subtitle,
  required List<Widget> children,
}) {
  return SafeArea(
    child: Padding(
      padding: EdgeInsets.fromLTRB(
        20,
        20,
        20,
        20 + MediaQuery.of(ctx).viewInsets.bottom,
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: Theme.of(ctx).textTheme.titleMedium),
            const SizedBox(height: 6),
            Text(
              subtitle,
              style: TextStyle(
                color: Theme.of(ctx).colorScheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(height: 16),
            ...children,
          ],
        ),
      ),
    ),
  );
}

Future<void> _openCreatedChat(
  BuildContext context,
  TelegramService tg,
  TgChat chat,
) async {
  await Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) => TelegramChatScreen(telegram: tg, chat: chat),
    ),
  );
}

/// New Channel flow (TDLib createNewSupergroupChat, is_channel: true).
Future<void> showCreateChannelSheet(
  BuildContext context,
  TelegramService tg,
) async {
  final title = TextEditingController();
  final description = TextEditingController();
  var busy = false;
  String? error;
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setSheetState) => _sheetShell(
        ctx,
        title: 'ချန်နယ် အသစ်',
        subtitle:
            'နာမည်ပေးပြီး ကိုယ်ပိုင် Telegram ချန်နယ် ဖွင့်ပါ။ '
            'Public @username ကိုတော့ နောက်မှ ဆက်တင်မှာ ထည့်နိုင်ပါတယ်။',
        children: [
          TextField(
            controller: title,
            autofocus: true,
            maxLength: 128,
            decoration: const InputDecoration(
              labelText: 'ချန်နယ် နာမည်',
              hintText: 'ဥပမာ — Xsite သတင်း',
              counterText: '',
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: description,
            maxLines: 3,
            maxLength: 255,
            decoration: const InputDecoration(
              labelText: 'ဖော်ပြချက် (မထည့်လည်း ရ)',
              counterText: '',
            ),
          ),
          if (error != null) ...[
            const SizedBox(height: 10),
            Text(error!, style: const TextStyle(color: XColors.danger)),
          ],
          const SizedBox(height: 16),
          FilledButton(
            onPressed: busy
                ? null
                : () async {
                    if (title.text.trim().isEmpty) {
                      setSheetState(() => error = 'ချန်နယ် နာမည် ထည့်ပါ။');
                      return;
                    }
                    setSheetState(() {
                      busy = true;
                      error = null;
                    });
                    try {
                      final chat = await tg.createChannel(
                        title.text,
                        description: description.text,
                      );
                      if (!ctx.mounted) return;
                      Navigator.pop(ctx);
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: Text('ချန်နယ် ဖွင့်ပြီးပါပြီ')),
                      );
                      await _openCreatedChat(context, tg, chat);
                    } catch (e) {
                      setSheetState(() {
                        busy = false;
                        error = e is TgException ? e.burmese : '$e';
                      });
                    }
                  },
            child: Text(busy ? 'ဖွင့်နေပါတယ်…' : 'ချန်နယ် ဖွင့်မယ်'),
          ),
        ],
      ),
    ),
  );
  title.dispose();
  description.dispose();
}

/// New Group flow (TDLib supergroup + addChatMembers for chosen contacts).
Future<void> showCreateGroupSheet(
  BuildContext context,
  TelegramService tg,
) async {
  final title = TextEditingController();
  final description = TextEditingController();
  final selected = <int>{};
  var busy = false;
  String? error;
  if (tg.contacts.isEmpty) unawaited(tg.loadContacts());
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setSheetState) => ListenableBuilder(
        listenable: tg,
        builder: (ctx, _) => _sheetShell(
          ctx,
          title: 'အုပ်စု အသစ်',
          subtitle:
              'နာမည်ပေးပြီး အဆက်အသွယ်ထဲက အဖွဲ့ဝင် ရွေးထည့်ပါ။ '
              'အဖွဲ့ဝင် မရွေးဘဲလည်း အရင် ဖွဲ့ထားလို့ ရပါတယ်။',
          children: [
            TextField(
              controller: title,
              autofocus: true,
              maxLength: 128,
              decoration: const InputDecoration(
                labelText: 'အုပ်စု နာမည်',
                counterText: '',
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: description,
              maxLines: 2,
              maxLength: 255,
              decoration: const InputDecoration(
                labelText: 'ဖော်ပြချက် (မထည့်လည်း ရ)',
                counterText: '',
              ),
            ),
            const SizedBox(height: 14),
            Text(
              'အဖွဲ့ဝင် ရွေးမယ် (${selected.length} ယောက် ရွေးထား)',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 6),
            if (tg.contactsLoading && tg.contacts.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 14),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (tg.contacts.isEmpty)
              Text(
                'အဆက်အသွယ် မရှိသေးပါ။ အုပ်စုကို အရင် ဖွဲ့ပြီး နောက်မှ ထည့်နိုင်ပါတယ်။',
                style: TextStyle(
                  color: Theme.of(ctx).colorScheme.onSurfaceVariant,
                ),
              )
            else
              ConstrainedBox(
                constraints: BoxConstraints(
                  maxHeight: MediaQuery.of(ctx).size.height * 0.32,
                ),
                child: ListView.builder(
                  shrinkWrap: true,
                  itemCount: tg.contacts.length,
                  itemBuilder: (ctx, i) {
                    final user = tg.contacts[i];
                    final checked = selected.contains(user.id);
                    return CheckboxListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      secondary: TgAvatar(
                        name: user.displayName,
                        photoPath: user.photoPath,
                        miniThumb: user.miniThumb,
                        size: 38,
                        online: user.isOnline,
                      ),
                      title: Text(
                        user.displayName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      subtitle: user.username.isNotEmpty
                          ? Text('@${user.username}')
                          : null,
                      value: checked,
                      onChanged: (v) => setSheetState(() {
                        if (v == true) {
                          selected.add(user.id);
                        } else {
                          selected.remove(user.id);
                        }
                      }),
                    );
                  },
                ),
              ),
            if (error != null) ...[
              const SizedBox(height: 10),
              Text(error!, style: const TextStyle(color: XColors.danger)),
            ],
            const SizedBox(height: 16),
            FilledButton(
              onPressed: busy
                  ? null
                  : () async {
                      if (title.text.trim().isEmpty) {
                        setSheetState(() => error = 'အုပ်စု နာမည် ထည့်ပါ။');
                        return;
                      }
                      setSheetState(() {
                        busy = true;
                        error = null;
                      });
                      try {
                        final result = await tg.createGroup(
                          title.text,
                          description: description.text,
                          memberUserIds: selected.toList(),
                        );
                        if (!ctx.mounted) return;
                        Navigator.pop(ctx);
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(
                              result.failedUserIds.isEmpty
                                  ? 'အုပ်စု ဖွဲ့ပြီးပါပြီ'
                                  : 'အုပ်စု ဖွဲ့ပြီးပါပြီ။ အဖွဲ့ဝင် '
                                        '${result.failedUserIds.length} ယောက် '
                                        'ထည့်လို့ မရခဲ့ပါ (privacy ဆက်တင်ကြောင့် ဖြစ်နိုင်ပါတယ်)။',
                            ),
                          ),
                        );
                        await _openCreatedChat(context, tg, result.chat);
                      } catch (e) {
                        setSheetState(() {
                          busy = false;
                          error = e is TgException ? e.burmese : '$e';
                        });
                      }
                    },
              child: Text(busy ? 'ဖွဲ့နေပါတယ်…' : 'အုပ်စု ဖွဲ့မယ်'),
            ),
          ],
        ),
      ),
    ),
  );
  title.dispose();
  description.dispose();
}

/// Add Contact flow (TDLib addContact by phone number).
Future<void> showAddContactSheet(
  BuildContext context,
  TelegramService tg,
) async {
  final phone = TextEditingController(text: '+95');
  final firstName = TextEditingController();
  final lastName = TextEditingController();
  var busy = false;
  String? error;
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setSheetState) => _sheetShell(
        ctx,
        title: 'အဆက်အသွယ် အသစ်',
        subtitle: 'ဖုန်းနံပါတ်နဲ့ နာမည် ထည့်ပြီး Telegram အဆက်အသွယ်ထဲ ထည့်ပါ။',
        children: [
          TextField(
            controller: phone,
            keyboardType: TextInputType.phone,
            decoration: const InputDecoration(
              labelText: 'ဖုန်းနံပါတ်',
              hintText: '+959xxxxxxxxx',
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: firstName,
            decoration: const InputDecoration(labelText: 'နာမည်'),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: lastName,
            decoration: const InputDecoration(
              labelText: 'နာမည် နောက်ပိုင်း (မထည့်လည်း ရ)',
            ),
          ),
          if (error != null) ...[
            const SizedBox(height: 10),
            Text(error!, style: const TextStyle(color: XColors.danger)),
          ],
          const SizedBox(height: 16),
          FilledButton(
            onPressed: busy
                ? null
                : () async {
                    if (phone.text.trim().length < 7 ||
                        firstName.text.trim().isEmpty) {
                      setSheetState(
                        () => error = 'ဖုန်းနံပါတ်နဲ့ နာမည် နှစ်ခုလုံး ထည့်ပါ။',
                      );
                      return;
                    }
                    setSheetState(() {
                      busy = true;
                      error = null;
                    });
                    try {
                      final user = await tg.addContactByPhone(
                        phoneNumber: phone.text,
                        firstName: firstName.text,
                        lastName: lastName.text,
                      );
                      if (!ctx.mounted) return;
                      Navigator.pop(ctx);
                      if (user.id == 0) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(
                            content: Text(
                              'အဆက်အသွယ် ထည့်ပြီးပါပြီ။ ဒီနံပါတ်မှာ Telegram '
                              'account မရှိသေးလို့ chat တော့ စလို့ မရသေးပါ။',
                            ),
                          ),
                        );
                        return;
                      }
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          content: Text(
                            '${user.displayName} ကို အဆက်အသွယ်ထဲ ထည့်ပြီးပါပြီ',
                          ),
                        ),
                      );
                      final chat = await tg.createPrivateChat(user.id);
                      if (!context.mounted) return;
                      await _openCreatedChat(context, tg, chat);
                    } catch (e) {
                      setSheetState(() {
                        busy = false;
                        error = e is TgException ? e.burmese : '$e';
                      });
                    }
                  },
            child: Text(busy ? 'ထည့်နေပါတယ်…' : 'အဆက်အသွယ် ထည့်မယ်'),
          ),
        ],
      ),
    ),
  );
  phone.dispose();
  firstName.dispose();
  lastName.dispose();
}

// ---------------------------------------------------------------------------
// Voice / audio bubble with native playback
// ---------------------------------------------------------------------------
class _VoiceBubble extends StatefulWidget {
  final TelegramService telegram;
  final TgMessage message;
  final Color fg;
  const _VoiceBubble({
    required this.telegram,
    required this.message,
    required this.fg,
  });

  @override
  State<_VoiceBubble> createState() => _VoiceBubbleState();
}

class _VoiceBubbleState extends State<_VoiceBubble> {
  bool _busy = false;
  bool _playing = false;
  StreamSubscription<void>? _doneSub;

  @override
  void dispose() {
    _doneSub?.cancel();
    if (_playing) NativeMedia.stopAudio();
    super.dispose();
  }

  Future<void> _toggle() async {
    if (_playing) {
      await NativeMedia.stopAudio();
      if (mounted) setState(() => _playing = false);
      return;
    }
    setState(() => _busy = true);
    try {
      var path = widget.message.mediaPath;
      if (path == null && widget.message.mediaFileId != null) {
        path = await widget.telegram.downloadFile(widget.message.mediaFileId!);
        widget.message.mediaPath = path;
      }
      if (path == null) throw 'အသံဖိုင် ဒေါင်းလို့ မရပါ';
      _doneSub?.cancel();
      _doneSub = NativeMedia.audioDone.listen((_) {
        if (mounted) setState(() => _playing = false);
      });
      await NativeMedia.playAudio(path);
      if (mounted) setState(() => _playing = true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text('$e')));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.message.mediaDuration;
    final label =
        '${(d ~/ 60).toString().padLeft(2, '0')}:'
        '${(d % 60).toString().padLeft(2, '0')}';
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Material(
          color: widget.fg.withValues(alpha: 0.12),
          shape: const CircleBorder(),
          child: IconButton(
            icon: _busy
                ? SizedBox(
                    width: 20,
                    height: 20,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: widget.fg,
                    ),
                  )
                : Icon(
                    _playing ? Icons.pause : Icons.play_arrow,
                    color: widget.fg,
                  ),
            onPressed: _busy ? null : _toggle,
          ),
        ),
        const SizedBox(width: 10),
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              widget.message.mediaKind == 'voice'
                  ? 'အသံမှတ်စု'
                  : (widget.message.mediaFileName.isNotEmpty
                        ? widget.message.mediaFileName
                        : 'အသံဖိုင်'),
              style: TextStyle(
                fontSize: 14.5,
                fontWeight: FontWeight.w600,
                color: widget.fg,
              ),
            ),
            Text(
              label,
              style: TextStyle(
                fontSize: 12.5,
                color: widget.fg.withValues(alpha: 0.75),
              ),
            ),
          ],
        ),
        const SizedBox(width: 12),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// Document / video / animation bubble: download then open with system app
// ---------------------------------------------------------------------------
class _FileBubble extends StatefulWidget {
  final TelegramService telegram;
  final TgMessage message;
  final Color fg;
  const _FileBubble({
    required this.telegram,
    required this.message,
    required this.fg,
  });

  @override
  State<_FileBubble> createState() => _FileBubbleState();
}

class _FileBubbleState extends State<_FileBubble> {
  bool _busy = false;

  String get _mime => switch (widget.message.mediaKind) {
    'video' || 'animation' => 'video/*',
    _ => '*/*',
  };

  Future<void> _open() async {
    setState(() => _busy = true);
    try {
      var path = widget.message.mediaPath;
      if (path == null && widget.message.mediaFileId != null) {
        path = await widget.telegram.downloadFile(widget.message.mediaFileId!);
        widget.message.mediaPath = path;
      }
      if (path == null) throw 'ဖိုင် ဒေါင်းလို့ မရပါ';
      await NativeMedia.openFile(path, mime: _mime);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('ဖွင့်လို့ မရပါ — ဖိုင် ဒေါင်းပြီးပါပြီ ($e)')),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final msg = widget.message;
    final icon = switch (msg.mediaKind) {
      'video' => Icons.videocam_outlined,
      'animation' => Icons.gif_box_outlined,
      _ => Icons.insert_drive_file_outlined,
    };
    final name = msg.mediaFileName.isNotEmpty
        ? msg.mediaFileName
        : switch (msg.mediaKind) {
            'video' => 'ဗီဒီယို',
            'animation' => 'GIF',
            _ => 'ဖိုင်',
          };
    final sizeMb = msg.mediaSize > 0
        ? ' · ${(msg.mediaSize / 1048576).toStringAsFixed(1)} MB'
        : '';
    final dur = msg.mediaDuration > 0 ? ' · ${msg.mediaDuration}s' : '';
    return InkWell(
      onTap: _busy ? null : _open,
      borderRadius: BorderRadius.circular(12),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (msg.miniThumb != null)
              ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: Image.memory(
                  msg.miniThumb!,
                  width: 64,
                  height: 64,
                  fit: BoxFit.cover,
                  errorBuilder: (_, __, ___) => Icon(icon, color: widget.fg),
                ),
              )
            else
              Material(
                color: widget.fg.withValues(alpha: 0.12),
                shape: const CircleBorder(),
                child: Padding(
                  padding: const EdgeInsets.all(10),
                  child: _busy
                      ? SizedBox(
                          width: 22,
                          height: 22,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: widget.fg,
                          ),
                        )
                      : Icon(icon, color: widget.fg),
                ),
              ),
            const SizedBox(width: 10),
            Flexible(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    name,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 14.5,
                      fontWeight: FontWeight.w600,
                      color: widget.fg,
                    ),
                  ),
                  Text(
                    _busy
                        ? 'ဒေါင်းနေတယ်…'
                        : '${msg.mediaPath != null ? 'ဖွင့်မယ်' : 'ဒေါင်းပြီး ဖွင့်မယ်'}$sizeMb$dur',
                    style: TextStyle(
                      fontSize: 12.5,
                      color: widget.fg.withValues(alpha: 0.75),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Chat actions sheet (long-press row / chat header menu)
// ---------------------------------------------------------------------------
Future<void> _showChatActions(
  BuildContext context,
  TelegramService tg,
  TgChat chat, {
  bool inChat = false,
}) async {
  void snack(Object e) {
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e is TgException ? e.burmese : '$e')),
      );
    }
  }

  await showModalBottomSheet<void>(
    context: context,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(
            leading: TgAvatar(
              name: chat.title,
              photoPath: chat.photoPath,
              miniThumb: chat.miniThumb,
              size: 40,
            ),
            title: Text(
              chat.title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            subtitle: Text(
              chat.isChannel
                  ? 'ချန်နယ်'
                  : chat.isGroup
                  ? 'အုပ်စု'
                  : 'ပုဂ္ဂိုလ်ရေး chat',
            ),
          ),
          ListTile(
            leading: Icon(
              chat.isMuted
                  ? Icons.notifications_outlined
                  : Icons.notifications_off_outlined,
              size: 21,
            ),
            title: Text(chat.isMuted ? 'အသံဖွင့်မယ်' : 'အသံပိတ်မယ် (Mute)'),
            onTap: () async {
              Navigator.pop(ctx);
              try {
                await tg.setChatMuted(chat.id, !chat.isMuted);
              } catch (e) {
                snack(e);
              }
            },
          ),
          ListTile(
            leading: const Icon(Icons.push_pin_outlined, size: 21),
            title: Text(chat.isPinned ? 'Pin ဖြုတ်မယ်' : 'အပေါ်မှာ Pin လုပ်မယ်'),
            onTap: () async {
              Navigator.pop(ctx);
              try {
                await tg.toggleChatPinned(chat.id, !chat.isPinned);
              } catch (e) {
                snack(e);
              }
            },
          ),
          ListTile(
            leading: const Icon(Icons.archive_outlined, size: 21),
            title: Text(chat.isArchived ? 'Archive က ထုတ်မယ်' : 'Archive လုပ်မယ်'),
            onTap: () async {
              Navigator.pop(ctx);
              try {
                await tg.setChatArchived(chat.id, !chat.isArchived);
                if (inChat && context.mounted) Navigator.of(context).pop();
              } catch (e) {
                snack(e);
              }
            },
          ),
          ListTile(
            leading: const Icon(Icons.photo_library_outlined, size: 21),
            title: const Text('Shared media'),
            subtitle: const Text('ဓာတ်ပုံ/ဗီဒီယို/ဖိုင်/အသံ/လင့်ခ်'),
            onTap: () {
              Navigator.pop(ctx);
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) =>
                      _SharedMediaScreen(telegram: tg, chat: chat),
                ),
              );
            },
          ),
          if (chat.isPrivate && !isServiceChatId(chat.id)) ...[
            ListTile(
              leading: const Icon(Icons.call_outlined, size: 21),
              title: const Text('အသံ ဖုန်းခေါ်မယ်'),
              onTap: () {
                Navigator.pop(ctx);
                _callLimitDialog(context, video: false);
              },
            ),
            ListTile(
              leading: const Icon(Icons.videocam_outlined, size: 21),
              title: const Text('ဗီဒီယို ဖုန်းခေါ်မယ်'),
              onTap: () {
                Navigator.pop(ctx);
                _callLimitDialog(context, video: true);
              },
            ),
          ],
          if (chat.isPrivate && !isServiceChatId(chat.id))
            ListTile(
              leading: const Icon(Icons.group_outlined, size: 21),
              title: const Text('အတူတူ ရှိတဲ့ အုပ်စုများ'),
              onTap: () {
                Navigator.pop(ctx);
                Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) =>
                        _CommonGroupsScreen(telegram: tg, userId: chat.id),
                  ),
                );
              },
            ),
          ListTile(
            leading: const Icon(Icons.mark_chat_unread_outlined, size: 21),
            title: const Text('မဖတ်ရသေးလို့ မှတ်မယ်'),
            onTap: () async {
              Navigator.pop(ctx);
              try {
                await tg.toggleChatMarkedUnread(chat.id, true);
              } catch (e) {
                snack(e);
              }
            },
          ),
          if (chat.isChannel || chat.isGroup) ...[
            ListTile(
              leading: const Icon(Icons.admin_panel_settings_outlined, size: 21),
              title: const Text('စီမံခန့်ခွဲမှု (Admin)'),
              subtitle: const Text('Toggles၊ join requests၊ admin log'),
              onTap: () {
                Navigator.pop(ctx);
                Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => TgAdminScreen(telegram: tg, chat: chat),
                  ),
                );
              },
            ),
            ListTile(
              leading: const Icon(Icons.group_add_outlined, size: 21),
              title: const Text('ဝင်မယ် (Join)'),
              onTap: () async {
                Navigator.pop(ctx);
                try {
                  await tg.joinChat(chat.id);
                  snack('ဝင်ပြီးပါပြီ');
                } catch (e) {
                  snack(e);
                }
              },
            ),
            ListTile(
              leading: const Icon(Icons.exit_to_app_outlined, size: 21),
              title: const Text('ထွက်မယ် (Leave)'),
              onTap: () async {
                Navigator.pop(ctx);
                try {
                  await tg.leaveChat(chat.id);
                  if (inChat && context.mounted) Navigator.of(context).pop();
                } catch (e) {
                  snack(e);
                }
              },
            ),
          ],
          if (chat.isPrivate && !isServiceChatId(chat.id))
            ListTile(
              leading: const Icon(Icons.block_outlined, size: 21),
              title: const Text('Block လုပ်မယ်'),
              onTap: () async {
                Navigator.pop(ctx);
                try {
                  await tg.setUserBlocked(chat.id, true);
                  snack('Block လုပ်ပြီးပါပြီ');
                } catch (e) {
                  snack(e);
                }
              },
            ),
          ListTile(
            leading: const Icon(Icons.timer_outlined, size: 21),
            title: const Text('Auto-delete အချိန်'),
            onTap: () async {
              Navigator.pop(ctx);
              final seconds = await showModalBottomSheet<int>(
                context: context,
                shape: const RoundedRectangleBorder(
                  borderRadius: BorderRadius.vertical(
                    top: Radius.circular(24),
                  ),
                ),
                builder: (c) => SafeArea(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      for (final (label, value) in [
                        ('ပိတ်မယ်', 0),
                        ('၁ ရက်', 86400),
                        ('၁ ပတ်', 604800),
                        ('၁ လ', 2678400),
                      ])
                        ListTile(
                          title: Text(label),
                          onTap: () => Navigator.pop(c, value),
                        ),
                      const SizedBox(height: 8),
                    ],
                  ),
                ),
              );
              if (seconds == null) return;
              try {
                await tg.setChatAutoDelete(chat.id, seconds);
                snack('Auto-delete သတ်မှတ်ပြီးပါပြီ');
              } catch (e) {
                snack(e);
              }
            },
          ),
          ListTile(
            leading: const Icon(
              Icons.delete_outline,
              size: 21,
              color: XColors.danger,
            ),
            title: const Text(
              'Chat ဖျက်မယ်',
              style: TextStyle(color: XColors.danger),
            ),
            onTap: () async {
              Navigator.pop(ctx);
              final ok = await showDialog<bool>(
                context: context,
                builder: (d) => AlertDialog(
                  title: const Text('Chat ဖျက်မလား?'),
                  content: const Text(
                    'ဒီ chat သမိုင်းကို ကိုယ့်ဘက်က ဖျက်ပြီး စာရင်းက ထုတ်ပါမယ်။',
                  ),
                  actions: [
                    TextButton(
                      onPressed: () => Navigator.pop(d, false),
                      child: const Text('မဖျက်ဘူး'),
                    ),
                    FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: XColors.danger,
                      ),
                      onPressed: () => Navigator.pop(d, true),
                      child: const Text('ဖျက်မယ်'),
                    ),
                  ],
                ),
              );
              if (ok != true) return;
              try {
                await tg.deleteChatHistory(chat.id);
                if (inChat && context.mounted) Navigator.of(context).pop();
              } catch (e) {
                snack(e);
              }
            },
          ),
          const SizedBox(height: 8),
        ],
      ),
    ),
  );
}

// ---------------------------------------------------------------------------
// Stories row + viewer + post
// ---------------------------------------------------------------------------
class _StoriesRow extends StatelessWidget {
  final TelegramService telegram;
  const _StoriesRow({required this.telegram});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return SizedBox(
      height: 92,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 4),
        children: [
          // Own story: post a photo story.
          InkWell(
            borderRadius: BorderRadius.circular(16),
            onTap: () => _postStory(context, telegram),
            child: SizedBox(
              width: 64,
              child: Column(
                children: [
                  Stack(
                    children: [
                      TgAvatar(
                        name: telegram.me?.displayName ?? 'ကိုယ်',
                        photoPath: telegram.me?.photoPath,
                        miniThumb: telegram.me?.miniThumb,
                        size: 56,
                      ),
                      Positioned(
                        right: 0,
                        bottom: 0,
                        child: Container(
                          decoration: BoxDecoration(
                            color: theme.colorScheme.primary,
                            shape: BoxShape.circle,
                            border: Border.all(
                              color: theme.scaffoldBackgroundColor,
                              width: 2,
                            ),
                          ),
                          child: Icon(
                            Icons.add,
                            size: 16,
                            color: theme.colorScheme.onPrimary,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  const Text(
                    'Story တင်မယ်',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 11.5),
                  ),
                ],
              ),
            ),
          ),
          for (final poster in telegram.storyPosters)
            if (telegram.chatById(poster.chatId) != null)
              InkWell(
                borderRadius: BorderRadius.circular(16),
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => _StoryViewer(
                      telegram: telegram,
                      posterChatId: poster.chatId,
                    ),
                  ),
                ),
                child: SizedBox(
                  width: 64,
                  child: Column(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(2.5),
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          border: Border.all(
                            color: poster.unread > 0
                                ? theme.colorScheme.primary
                                : theme.colorScheme.outline,
                            width: 2.5,
                          ),
                        ),
                        child: TgAvatar(
                          name: telegram.chatById(poster.chatId)!.title,
                          photoPath: telegram.chatById(poster.chatId)!.photoPath,
                          miniThumb: telegram.chatById(poster.chatId)!.miniThumb,
                          size: 51,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        telegram.chatById(poster.chatId)!.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 11.5),
                      ),
                    ],
                  ),
                ),
              ),
        ],
      ),
    );
  }
}

Future<void> _postStory(BuildContext context, TelegramService tg) async {
  void snack(String m) {
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
    }
  }

  try {
    if (!await tg.canPostStory()) {
      snack('Story တင်လို့ မရသေးပါ (Telegram ကန့်သတ်ချက် / Premium လိုနိုင်ပါတယ်)');
      return;
    }
    final picked = await NativeMedia.pickFile(mime: 'image/*');
    if (picked == null) return;
    await tg.postPhotoStory(picked.path);
    snack('Story တင်ပြီးပါပြီ');
    await tg.loadStoryPosters();
  } on TgException catch (e) {
    snack(e.burmese);
  } catch (e) {
    snack('Story တင်လို့ မရပါ: $e');
  }
}

class _StoryViewer extends StatefulWidget {
  final TelegramService telegram;
  final int posterChatId;
  const _StoryViewer({required this.telegram, required this.posterChatId});

  @override
  State<_StoryViewer> createState() => _StoryViewerState();
}

class _StoryViewerState extends State<_StoryViewer> {
  List<TgStory> _stories = const [];
  int _index = 0;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final stories = await widget.telegram.activeStoriesOf(
        widget.posterChatId,
      );
      if (!mounted) return;
      setState(() {
        _stories = stories;
        _loading = false;
      });
      if (stories.isNotEmpty) _show(0);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e is TgException ? e.burmese : '$e';
      });
    }
  }

  Future<void> _show(int i) async {
    if (i < 0 || i >= _stories.length) return;
    setState(() => _index = i);
    final story = _stories[i];
    widget.telegram.viewStories(widget.posterChatId, [story.id]);
    if (story.photoPath == null && story.photoFileId != null) {
      final path = await widget.telegram.downloadFile(story.photoFileId!);
      if (mounted && path != null) {
        setState(() => story.photoPath = path);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final chat = widget.telegram.chatById(widget.posterChatId);
    final story = _stories.isEmpty ? null : _stories[_index];
    return Scaffold(
      backgroundColor: Colors.black,
      body: SafeArea(
        child: Column(
          children: [
            Row(
              children: [
                IconButton(
                  icon: const Icon(Icons.close, color: Colors.white),
                  onPressed: () => Navigator.of(context).pop(),
                ),
                TgAvatar(
                  name: chat?.title ?? '',
                  photoPath: chat?.photoPath,
                  miniThumb: chat?.miniThumb,
                  size: 36,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    chat?.title ?? '',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: Colors.white,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                if (_stories.length > 1)
                  Text(
                    '${_index + 1}/${_stories.length}',
                    style: const TextStyle(color: Colors.white70),
                  ),
                const SizedBox(width: 12),
              ],
            ),
            if (_stories.length > 1)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: Row(
                  children: [
                    for (var i = 0; i < _stories.length; i++)
                      Expanded(
                        child: Container(
                          height: 3,
                          margin: const EdgeInsets.symmetric(horizontal: 2),
                          decoration: BoxDecoration(
                            color: i <= _index
                                ? Colors.white
                                : Colors.white30,
                            borderRadius: BorderRadius.circular(99),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _error != null
                  ? Center(
                      child: Text(
                        _error!,
                        style: const TextStyle(color: Colors.white),
                      ),
                    )
                  : story == null
                  ? const Center(
                      child: Text(
                        'Story မရှိတော့ပါ',
                        style: TextStyle(color: Colors.white),
                      ),
                    )
                  : GestureDetector(
                      onTapUp: (details) {
                        final w = MediaQuery.of(context).size.width;
                        if (details.globalPosition.dx < w / 3) {
                          _show(_index - 1);
                        } else {
                          _show(_index + 1);
                        }
                      },
                      child: Center(
                        child: story.photoPath != null
                            ? Image.file(
                                File(story.photoPath!),
                                fit: BoxFit.contain,
                              )
                            : story.miniThumb != null
                            ? Image.memory(
                                story.miniThumb!,
                                fit: BoxFit.contain,
                              )
                            : const CircularProgressIndicator(),
                      ),
                    ),
            ),
            if (story != null && story.caption.isNotEmpty)
              Padding(
                padding: const EdgeInsets.all(16),
                child: Text(
                  story.caption,
                  style: const TextStyle(color: Colors.white, fontSize: 15),
                ),
              ),
            if (story != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    for (final e in ['❤️', '🔥', '👏', '😂'])
                      InkWell(
                        customBorder: const CircleBorder(),
                        onTap: () async {
                          try {
                            await widget.telegram.setStoryReaction(
                              widget.posterChatId,
                              story.id,
                              e,
                            );
                            if (mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(content: Text('$e ပို့ပြီးပါပြီ')),
                              );
                            }
                          } catch (err) {
                            if (mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(content: Text('$err')),
                              );
                            }
                          }
                        },
                        child: Padding(
                          padding: const EdgeInsets.all(8),
                          child: Text(e, style: const TextStyle(fontSize: 26)),
                        ),
                      ),
                  ],
                ),
              ),
            if (story != null && story.isVideo)
              const Padding(
                padding: EdgeInsets.only(bottom: 16),
                child: Text(
                  'ဗီဒီယို story — ပုံကိုပဲ ပြထားပါတယ်',
                  style: TextStyle(color: Colors.white70, fontSize: 12.5),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Poll bubble with voting
// ---------------------------------------------------------------------------
class _PollBubble extends StatelessWidget {
  final TelegramService telegram;
  final TgChat chat;
  final TgMessage message;
  final Color fg;
  const _PollBubble({
    required this.telegram,
    required this.chat,
    required this.message,
    required this.fg,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ConstrainedBox(
      constraints: const BoxConstraints(minWidth: 220),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            message.pollQuestion,
            style: TextStyle(
              fontSize: 15.5,
              fontWeight: FontWeight.w700,
              height: 1.55,
              color: fg,
            ),
          ),
          Text(
            message.pollClosed
                ? 'စစ်တမ်း ပိတ်ပြီးပါပြီ · မဲ ${message.pollTotalVoters}'
                : 'စစ်တမ်း · မဲ ${message.pollTotalVoters}',
            style: TextStyle(fontSize: 12.5, color: fg.withValues(alpha: 0.7)),
          ),
          const SizedBox(height: 8),
          for (var i = 0; i < message.pollOptions.length; i++)
            InkWell(
              borderRadius: BorderRadius.circular(10),
              onTap: message.pollClosed
                  ? null
                  : () async {
                      try {
                        await telegram.votePoll(chat.id, message.id, [i]);
                      } catch (e) {
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              content: Text(
                                e is TgException ? e.burmese : '$e',
                              ),
                            ),
                          );
                        }
                      }
                    },
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 5),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        if (message.pollOptions[i].chosen)
                          Padding(
                            padding: const EdgeInsets.only(right: 6),
                            child: Icon(
                              Icons.check_circle,
                              size: 16,
                              color: theme.colorScheme.primary,
                            ),
                          ),
                        Expanded(
                          child: Text(
                            message.pollOptions[i].text,
                            style: TextStyle(fontSize: 14.5, color: fg),
                          ),
                        ),
                        Text(
                          '${message.pollOptions[i].percent}%',
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: fg,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(99),
                      child: LinearProgressIndicator(
                        value: message.pollOptions[i].percent / 100,
                        minHeight: 5,
                        backgroundColor: fg.withValues(alpha: 0.12),
                        color: theme.colorScheme.primary,
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Downloadable thumbnail for sticker/GIF pickers.
class _RemoteThumb extends StatefulWidget {
  final TelegramService telegram;
  final int fileId;
  final String fallback;
  const _RemoteThumb({
    required this.telegram,
    required this.fileId,
    required this.fallback,
  });

  @override
  State<_RemoteThumb> createState() => _RemoteThumbState();
}

class _RemoteThumbState extends State<_RemoteThumb> {
  String? _path;

  @override
  void initState() {
    super.initState();
    if (widget.fileId != 0) {
      widget.telegram.downloadFile(widget.fileId, priority: 8).then((p) {
        if (mounted && p != null) setState(() => _path = p);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_path != null) {
      return ClipRRect(
        borderRadius: BorderRadius.circular(12),
        child: Image.file(
          File(_path!),
          fit: BoxFit.cover,
          errorBuilder: (_, __, ___) => Center(
            child: Text(widget.fallback, style: const TextStyle(fontSize: 28)),
          ),
        ),
      );
    }
    return Center(
      child: Text(widget.fallback, style: const TextStyle(fontSize: 28)),
    );
  }
}

// ---------------------------------------------------------------------------
// News full-screen edge-to-edge (immersive, no bottom nav)
// ---------------------------------------------------------------------------
class _NewsFullscreen extends StatefulWidget {
  final TelegramService telegram;
  const _NewsFullscreen({required this.telegram});

  @override
  State<_NewsFullscreen> createState() => _NewsFullscreenState();
}

class _NewsFullscreenState extends State<_NewsFullscreen> {
  @override
  void initState() {
    super.initState();
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
  }

  @override
  void dispose() {
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Stack(
        children: [
          TelegramNewsTab(telegram: widget.telegram),
          Positioned(
            top: 8,
            right: 8,
            child: SafeArea(
              child: Material(
                color: Theme.of(
                  context,
                ).colorScheme.surface.withValues(alpha: 0.85),
                shape: const CircleBorder(),
                child: IconButton(
                  icon: const Icon(Icons.close_fullscreen, size: 20),
                  tooltip: 'ပိတ်မယ်',
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Channel post comments via discussion group
// ---------------------------------------------------------------------------
class _CommentsScreen extends StatefulWidget {
  final TelegramService telegram;
  final TgChat channel;
  final TgMessage message;
  const _CommentsScreen({
    required this.telegram,
    required this.channel,
    required this.message,
  });

  @override
  State<_CommentsScreen> createState() => _CommentsScreenState();
}

class _CommentsScreenState extends State<_CommentsScreen> {
  List<TgMessage> _comments = const [];
  bool _loading = true;
  bool _sending = false;
  String? _error;
  final _composer = TextEditingController();
  final _scroll = ScrollController();

  TelegramService get tg => widget.telegram;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _composer.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final comments = await tg.postComments(
        widget.channel.id,
        widget.message.id,
      );
      if (!mounted) return;
      setState(() {
        _comments = comments;
        _loading = false;
        if (comments.isEmpty && widget.message.replyCount == 0) {
          _error = 'Comment မရှိသေးပါ — ပထမဆုံး ရေးလိုက်ပါ။ '
              'ဒီချန်နယ်မှာ discussion group မရှိရင် comment ရေးလို့ မရပါ။';
        }
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e is TgException ? e.burmese : '$e';
      });
    }
  }

  Future<void> _send() async {
    final text = _composer.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    try {
      await tg.postComment(widget.channel.id, widget.message.id, text);
      _composer.clear();
      await _load();
      if (_scroll.hasClients) {
        _scroll.animateTo(
          _scroll.position.maxScrollExtent,
          duration: const Duration(milliseconds: 250),
          curve: Curves.easeOut,
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              e is TgException && e.code == 404
                  ? 'ဒီချန်နယ်မှာ discussion group မရှိလို့ comment ရေးလို့ မရပါ'
                  : e is TgException
                  ? e.burmese
                  : '$e',
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              widget.channel.title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
            ),
            Text(
              'Comments${widget.message.replyCount > 0 ? ' · ${widget.message.replyCount}' : ''}',
              style: TextStyle(
                fontSize: 12.5,
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ],
        ),
      ),
      body: Column(
        children: [
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView(
                      controller: _scroll,
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                      children: [
                        // Original post preview
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: theme.colorScheme.surfaceContainerHighest,
                            borderRadius: BorderRadius.circular(16),
                          ),
                          child: Text(
                            widget.message.preview,
                            maxLines: 6,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 14.5, height: 1.6),
                          ),
                        ),
                        const SizedBox(height: 14),
                        if (_error != null)
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 24),
                            child: Text(
                              _error!,
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: theme.colorScheme.onSurfaceVariant,
                              ),
                            ),
                          ),
                        for (final c in _comments)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 12),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                TgAvatar(
                                  name:
                                      tg.userById(c.senderUserId)
                                          ?.displayName ??
                                      '?',
                                  photoPath: tg
                                      .userById(c.senderUserId)
                                      ?.photoPath,
                                  miniThumb: tg
                                      .userById(c.senderUserId)
                                      ?.miniThumb,
                                  size: 36,
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Row(
                                        children: [
                                          Expanded(
                                            child: Text(
                                              tg.userById(c.senderUserId)
                                                      ?.displayName ??
                                                  'အသုံးပြုသူ',
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                              style: const TextStyle(
                                                fontSize: 13.5,
                                                fontWeight: FontWeight.w700,
                                              ),
                                            ),
                                          ),
                                          Text(
                                            _fmtTime(c.dateTime),
                                            style: TextStyle(
                                              fontSize: 12,
                                              color: theme
                                                  .colorScheme
                                                  .onSurfaceVariant,
                                            ),
                                          ),
                                        ],
                                      ),
                                      if (c.photoFileId != null)
                                        _MessagePhoto(
                                          telegram: tg,
                                          message: c,
                                        ),
                                      if (c.bubbleText.isNotEmpty)
                                        Text(
                                          c.bubbleText,
                                          style: const TextStyle(
                                            fontSize: 15,
                                            height: 1.6,
                                          ),
                                        ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
                      ],
                    ),
                  ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _composer,
                      minLines: 1,
                      maxLines: 4,
                      decoration: const InputDecoration(
                        hintText: 'Comment ရေးပါ…',
                        isDense: true,
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.all(Radius.circular(999)),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Material(
                    color: theme.colorScheme.primary,
                    shape: const CircleBorder(),
                    child: IconButton(
                      icon: _sending
                          ? SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: theme.colorScheme.onPrimary,
                              ),
                            )
                          : Icon(
                              Icons.arrow_upward,
                              color: theme.colorScheme.onPrimary,
                            ),
                      onPressed: _sending ? null : _send,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

// Saved Messages + @xsitemm joined-look top rows (never silent join).
class _PinnedTopRows extends StatelessWidget {
  final TelegramService telegram;
  const _PinnedTopRows({required this.telegram});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final me = telegram.me;
    final saved = me == null ? null : telegram.chatById(me.id);
    final xsite = telegram.xsiteChat;
    if (xsite == null) {
      // Kick off resolve; synthetic joined-look row shows meanwhile.
      WidgetsBinding.instance.addPostFrameCallback(
        (_) => telegram.ensureXsite(),
      );
    }
    Widget row({
      required String title,
      required String subtitle,
      required IconData icon,
      required VoidCallback onTap,
      bool verified = false,
    }) {
      return InkWell(
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 68),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
          child: Row(
            children: [
              Container(
                width: 48,
                height: 48,
                decoration: BoxDecoration(
                  color: theme.colorScheme.primary,
                  shape: BoxShape.circle,
                ),
                child: Icon(icon, color: theme.colorScheme.onPrimary),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Row(
                      children: [
                        Flexible(
                          child: Text(
                            title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w600,
                              height: 1.5,
                            ),
                          ),
                        ),
                        if (verified) ...[
                          const SizedBox(width: 4),
                          const Icon(
                            Icons.verified,
                            size: 20,
                            color: Color(0xFF229ED9),
                          ),
                        ],
                      ],
                    ),
                    Text(
                      subtitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 14,
                        height: 1.55,
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      );
    }

    return Column(
      children: [
        row(
          title: xsite?.title ?? 'Xsite',
          subtitle: xsite?.lastMessage?.preview ?? 'x.me/xsitemm',
          icon: Icons.campaign_outlined,
          verified: true,
          onTap: () async {
            var chat = xsite;
            if (chat == null) {
              await telegram.ensureXsite();
              chat = telegram.xsiteChat;
            }
            if (chat != null && context.mounted) {
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) =>
                      TelegramChatScreen(telegram: telegram, chat: chat!),
                ),
              );
            }
          },
        ),
        if (saved != null)
          row(
            title: 'Saved Messages',
            subtitle: saved.lastMessage?.preview ?? 'ကိုယ့်အတွက်သိမ်း',
            icon: Icons.bookmark_outline,
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) =>
                    TelegramChatScreen(telegram: telegram, chat: saved),
              ),
            ),
          ),
      ],
    );
  }
}

/// Render TDLib text entities (bold/italic/code/spoiler/underline/strike).
TextSpan _formattedSpan(TgMessage message, Color fg, TelegramService telegram) {
  final text = message.bubbleText;
  final base = TextStyle(fontSize: 16, height: 1.65, color: fg);
  if (message.entities.isEmpty || message.text.isEmpty) {
    return TextSpan(text: text, style: base);
  }
  final spans = <InlineSpan>[];
  var cursor = 0;
  final sorted = [...message.entities]
    ..sort((a, b) => a.offset.compareTo(b.offset));
  for (final e in sorted) {
    if (e.offset < cursor || e.offset >= text.length) continue;
    if (e.offset > cursor) {
      spans.add(TextSpan(text: text.substring(cursor, e.offset), style: base));
    }
    final end = (e.offset + e.length).clamp(0, text.length);
    var style = base;
    switch (e.type) {
      case 'textEntityTypeBold':
        style = base.copyWith(fontWeight: FontWeight.w700);
      case 'textEntityTypeItalic':
        style = base.copyWith(fontStyle: FontStyle.italic);
      case 'textEntityTypeCode':
      case 'textEntityTypePre':
        style = base.copyWith(fontFamily: 'monospace');
      case 'textEntityTypeUnderline':
        style = base.copyWith(decoration: TextDecoration.underline);
      case 'textEntityTypeStrikethrough':
        style = base.copyWith(decoration: TextDecoration.lineThrough);
      case 'textEntityTypeSpoiler':
        style = base.copyWith(
          backgroundColor: fg.withValues(alpha: 0.35),
          color: Colors.transparent,
        );
      case 'textEntityTypeUrl':
      case 'textEntityTypeTextUrl':
        style = base.copyWith(decoration: TextDecoration.underline);
    }
    if (e.type == 'textEntityTypeCustomEmoji' &&
        e.customEmojiId.isNotEmpty &&
        e.customEmojiId != '0') {
      spans.add(
        WidgetSpan(
          alignment: PlaceholderAlignment.middle,
          child: _CustomEmojiImage(
            telegram: telegram,
            customEmojiId: e.customEmojiId,
            fallback: text.substring(e.offset, end),
          ),
        ),
      );
    } else {
      spans.add(TextSpan(text: text.substring(e.offset, end), style: style));
    }
    cursor = end;
  }
  if (cursor < text.length) {
    spans.add(TextSpan(text: text.substring(cursor), style: base));
  }
  return TextSpan(children: spans, style: base);
}

class _CustomEmojiImage extends StatefulWidget {
  final TelegramService telegram;
  final String customEmojiId;
  final String fallback;
  const _CustomEmojiImage({
    required this.telegram,
    required this.customEmojiId,
    required this.fallback,
  });
  @override
  State<_CustomEmojiImage> createState() => _CustomEmojiImageState();
}

class _CustomEmojiImageState extends State<_CustomEmojiImage> {
  String? _path;
  @override
  void initState() {
    super.initState();
    _path = widget.telegram.customEmojiPath(widget.customEmojiId);
    if (_path == null) {
      widget.telegram.ensureCustomEmoji(widget.customEmojiId).then((p) {
        if (mounted && p != null) setState(() => _path = p);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_path == null) {
      return Text(widget.fallback, style: const TextStyle(fontSize: 16));
    }
    return Image.file(
      File(_path!),
      width: 20,
      height: 20,
      fit: BoxFit.contain,
      errorBuilder: (_, __, ___) =>
          Text(widget.fallback, style: const TextStyle(fontSize: 16)),
    );
  }
}

class _SharedMediaScreen extends StatefulWidget {
  final TelegramService telegram;
  final TgChat chat;
  const _SharedMediaScreen({required this.telegram, required this.chat});

  @override
  State<_SharedMediaScreen> createState() => _SharedMediaScreenState();
}

class _SharedMediaScreenState extends State<_SharedMediaScreen> {
  String _kind = 'photo';
  List<TgMessage> _items = const [];
  bool _loading = true;
  static const _kinds = [
    ('photo', 'ဓာတ်ပုံ'),
    ('video', 'ဗီဒီယို'),
    ('document', 'ဖိုင်'),
    ('audio', 'သီချင်း'),
    ('voice', 'အသံ'),
    ('link', 'လင့်ခ်'),
  ];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final items = await widget.telegram.sharedMedia(widget.chat.id, _kind);
    if (mounted) {
      setState(() {
        _items = items;
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Shared media')),
      body: Column(
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
            child: Row(
              children: [
                for (final (kind, label) in _kinds)
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: _FolderTab(
                      label: label,
                      active: _kind == kind,
                      onTap: () {
                        setState(() => _kind = kind);
                        _load();
                      },
                    ),
                  ),
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _items.isEmpty
                ? const Center(child: Text('မရှိသေးပါ'))
                : _kind == 'photo' || _kind == 'video'
                ? GridView.builder(
                    padding: const EdgeInsets.all(4),
                    gridDelegate:
                        const SliverGridDelegateWithFixedCrossAxisCount(
                          crossAxisCount: 3,
                          mainAxisSpacing: 4,
                          crossAxisSpacing: 4,
                        ),
                    itemCount: _items.length,
                    itemBuilder: (ctx, i) {
                      final m = _items[i];
                      return _RemoteThumb(
                        telegram: widget.telegram,
                        fileId: m.photoFileId ?? m.mediaFileId ?? 0,
                        fallback: m.mediaLabel,
                      );
                    },
                  )
                : ListView.builder(
                    itemCount: _items.length,
                    itemBuilder: (ctx, i) {
                      final m = _items[i];
                      return ListTile(
                        leading: const Icon(Icons.insert_drive_file_outlined),
                        title: Text(
                          m.preview,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                        ),
                        subtitle: Text(_fmtTime(m.dateTime)),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

class _CommonGroupsScreen extends StatelessWidget {
  final TelegramService telegram;
  final int userId;
  const _CommonGroupsScreen({required this.telegram, required this.userId});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('အတူတူ ရှိတဲ့ အုပ်စုများ')),
      body: FutureBuilder(
        future: telegram.groupsInCommon(userId),
        builder: (ctx, snap) {
          if (!snap.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final groups = snap.data!;
          if (groups.isEmpty) {
            return const Center(child: Text('အတူတူ အုပ်စု မရှိပါ'));
          }
          return ListView.builder(
            itemCount: groups.length,
            itemBuilder: (c, i) {
              final chat = groups[i];
              return ListTile(
                leading: TgAvatar(
                  name: chat.title,
                  photoPath: chat.photoPath,
                  miniThumb: chat.miniThumb,
                  size: 44,
                ),
                title: Text(chat.title),
                subtitle: Text(chat.isChannel ? 'ချန်နယ်' : 'အုပ်စု'),
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) =>
                        TelegramChatScreen(telegram: telegram, chat: chat),
                  ),
                ),
              );
            },
          );
        },
      ),
    );
  }
}


/// Telegram 1-to-1 calls need the native tgvoip engine, which TDLib does
/// not include; the webapp implements calls over MTProto/WebRTC instead.
/// Honest limit in the APK until a VoIP engine is bundled.
void _callLimitDialog(BuildContext context, {required bool video}) {
  showDialog<void>(
    context: context,
    builder: (d) => AlertDialog(
      title: Text(video ? 'ဗီဒီယို ဖုန်းခေါ်ဆိုမှု' : 'အသံ ဖုန်းခေါ်ဆိုမှု'),
      content: const Text(
        'APK မှာ Telegram call engine (tgvoip) မပါသေးလို့ '
        'ဒီကနေ တိုက်ရိုက် ခေါ်လို့ မရသေးပါ။ Webapp (xchat-mm.pages.dev) '
        'မှာ အသံ/ဗီဒီယို ခေါ်နိုင်ပါတယ်၊ ဒါမှမဟုတ် Telegram official '
        'app ကို သုံးပါ။',
      ),
      actions: [
        FilledButton(
          onPressed: () => Navigator.pop(d),
          child: const Text('ဟုတ်ပြီ'),
        ),
      ],
    ),
  );
}

// ---------------------------------------------------------------------------
// Full peer profile (official/webapp style): avatar tap anywhere opens it.
// ---------------------------------------------------------------------------
Future<void> openTgProfile(
  BuildContext context,
  TelegramService telegram, {
  TgChat? chat,
  TgUser? user,
}) async {
  var resolvedUser = user;
  if (resolvedUser == null && chat != null && chat.isPrivate) {
    resolvedUser = await telegram.ensureUser(chat.id);
  }
  if (!context.mounted) return;
  await Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) =>
          TgProfileScreen(telegram: telegram, chat: chat, user: resolvedUser),
    ),
  );
}

class TgProfileScreen extends StatefulWidget {
  final TelegramService telegram;
  final TgChat? chat;
  final TgUser? user;
  const TgProfileScreen({
    super.key,
    required this.telegram,
    this.chat,
    this.user,
  });
  @override
  State<TgProfileScreen> createState() => _TgProfileScreenState();
}

class _TgProfileScreenState extends State<TgProfileScreen> {
  String _bio = '';
  bool _blocked = false;
  List<TgChat> _common = const [];
  @override
  void initState() {
    super.initState();
    final u = widget.user;
    if (u != null) {
      widget.telegram.ensureUserPhoto(u);
      widget.telegram.userFullInfo(u.id).then((info) {
        if (mounted) {
          setState(() {
            _bio = info.bio;
            _blocked = info.isBlocked;
          });
        }
      });
      widget.telegram.groupsInCommon(u.id).then((g) {
        if (mounted) setState(() => _common = g);
      });
    }
    if (widget.chat != null) widget.telegram.ensureChatPhoto(widget.chat!);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tg = widget.telegram;
    final user = widget.user;
    final chat = widget.chat;
    final name = user?.displayName ?? chat?.title ?? 'Profile';
    final isChannel = chat?.isChannel == true;
    final isGroup = chat?.isGroup == true;
    return Scaffold(
      appBar: AppBar(title: const Text('Profile')),
      body: ListenableBuilder(
        listenable: tg,
        builder: (context, _) => ListView(
          padding: const EdgeInsets.fromLTRB(16, 18, 16, 96),
          children: [
            Center(
              child: TgAvatar(
                name: name,
                photoPath: user?.photoPath ?? chat?.photoPath,
                miniThumb: user?.miniThumb ?? chat?.miniThumb,
                size: 104,
                online: user?.isOnline ?? false,
              ),
            ),
            const SizedBox(height: 12),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Flexible(
                  child: Text(
                    name,
                    textAlign: TextAlign.center,
                    style: theme.textTheme.titleLarge,
                  ),
                ),
                if (chat?.id == tg.xsiteChatId || user?.isVerified == true) ...[
                  const SizedBox(width: 5),
                  const Icon(
                    Icons.verified,
                    size: 22,
                    color: Color(0xFF229ED9),
                  ),
                ],
              ],
            ),
            Text(
              user != null
                  ? (user.isOnline ? 'online' : 'နောက်ဆုံး တွေ့တာ မကြာသေးပါ')
                  : isChannel
                  ? 'Channel'
                  : isGroup
                  ? 'Group'
                  : '',
              textAlign: TextAlign.center,
              style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
            ),
            const SizedBox(height: 18),
            Row(
              children: [
                Expanded(
                  child: FilledButton.icon(
                    icon: const Icon(Icons.chat_bubble_outline, size: 19),
                    label: const Text('စာပို့မယ်'),
                    onPressed: () async {
                      var target = chat;
                      if (target == null && user != null) {
                        target = await tg.createPrivateChat(user.id);
                      }
                      if (target != null && context.mounted) {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => TelegramChatScreen(
                              telegram: tg,
                              chat: target!,
                            ),
                          ),
                        );
                      }
                    },
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton.icon(
                    icon: const Icon(Icons.share_outlined, size: 19),
                    label: const Text('မျှဝေမယ်'),
                    onPressed: () {
                      final uname = user?.username ?? '';
                      final link = chat?.id == tg.xsiteChatId
                          ? 'https://xchat-mm.pages.dev/@xsitemm'
                          : uname.isNotEmpty
                          ? 'https://xchat-mm.pages.dev/@$uname'
                          : '';
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          content: Text(
                            link.isEmpty ? 'Link မရှိပါ' : link,
                          ),
                        ),
                      );
                    },
                  ),
                ),
              ],
            ),
            const SizedBox(height: 18),
            Card(
              child: Column(
                children: [
                  if (user != null && user.phoneNumber.isNotEmpty)
                    ListTile(
                      leading: const Icon(Icons.phone_outlined, size: 21),
                      title: Text(user.phoneNumber),
                      subtitle: const Text('ဖုန်းနံပါတ်'),
                    ),
                  if (user != null && user.username.isNotEmpty)
                    ListTile(
                      leading: const Icon(Icons.alternate_email, size: 21),
                      title: Text('@${user.username}'),
                      subtitle: const Text('Username'),
                    ),
                  if (_bio.isNotEmpty)
                    ListTile(
                      leading: const Icon(Icons.info_outline, size: 21),
                      title: Text(_bio),
                      subtitle: const Text('ကိုယ့်အကြောင်း'),
                    ),
                  if (chat != null)
                    ListTile(
                      leading: Icon(
                        chat.isMuted
                            ? Icons.notifications_off_outlined
                            : Icons.notifications_outlined,
                        size: 21,
                      ),
                      title: Text(chat.isMuted ? 'Mute ဖွင့်ထားတယ်' : 'Mute ပိတ်ထားတယ်'),
                      trailing: Switch(
                        value: chat.isMuted,
                        onChanged: (v) => tg.setChatMuted(chat.id, v),
                      ),
                    ),
                  if (chat != null)
                    ListTile(
                      leading: const Icon(Icons.photo_library_outlined, size: 21),
                      title: const Text('မျှဝေထားတဲ့ Media'),
                      trailing: const Icon(Icons.chevron_right, size: 20),
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) =>
                              _SharedMediaScreen(telegram: tg, chat: chat),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            if (_common.isNotEmpty) ...[
              const SizedBox(height: 18),
              Text(
                'အတူတူ ပါတဲ့ Group များ',
                style: theme.textTheme.titleMedium,
              ),
              const SizedBox(height: 8),
              Card(
                child: Column(
                  children: [
                    for (final g in _common)
                      ListTile(
                        leading: TgAvatar(
                          name: g.title,
                          photoPath: g.photoPath,
                          miniThumb: g.miniThumb,
                          size: 42,
                        ),
                        title: Text(g.title),
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) =>
                                TelegramChatScreen(telegram: tg, chat: g),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ],
            if (user != null && user.id != tg.me?.id) ...[
              const SizedBox(height: 18),
              Card(
                child: Column(
                  children: [
                    ListTile(
                      leading: const Icon(Icons.block_outlined, size: 21),
                      title: Text(_blocked ? 'Block ဖြုတ်မယ်' : 'Block မယ်'),
                      onTap: () async {
                        await tg.toggleBlockUser(user.id, !_blocked);
                        if (mounted) setState(() => _blocked = !_blocked);
                      },
                    ),
                    if (chat != null)
                      ListTile(
                        leading: const Icon(
                          Icons.report_outlined,
                          size: 21,
                          color: XColors.danger,
                        ),
                        title: const Text(
                          'Report လုပ်မယ်',
                          style: TextStyle(color: XColors.danger),
                        ),
                        onTap: () async {
                          await tg.reportChat(chat.id);
                          if (context.mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text('Report ပို့ပြီးပါပြီ'),
                              ),
                            );
                          }
                        },
                      ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
