import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'telegram.dart';
import 'telegram_ui.dart' show TgAvatar;

/// Group/channel admin: toggles, join requests, admin log, members,
/// invite link, slow mode. All real TDLib calls; failures show Burmese.
class TgAdminScreen extends StatefulWidget {
  final TelegramService telegram;
  final TgChat chat;
  const TgAdminScreen({super.key, required this.telegram, required this.chat});

  @override
  State<TgAdminScreen> createState() => _TgAdminScreenState();
}

class _TgAdminScreenState extends State<TgAdminScreen> {
  bool _loading = true;
  bool _signMessages = false;
  bool _protectContent = false;
  bool _joinByRequest = false;
  bool _joinToSend = false;
  int _memberCount = 0;
  String _description = '';

  TelegramService get tg => widget.telegram;
  TgChat get chat => widget.chat;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final info = await tg.supergroupFullInfo(chat.id);
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (info != null) {
        _memberCount = (info['member_count'] as num?)?.toInt() ?? 0;
        _description = '${info['description'] ?? ''}';
        _protectContent = info['has_protected_content'] == true;
      }
    });
  }

  void _snack(Object e) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(e is TgException ? e.burmese : '$e')),
    );
  }

  Future<void> _toggle(
    bool value,
    Future<void> Function(bool) action,
    void Function(bool) apply,
  ) async {
    apply(value);
    try {
      await action(value);
    } catch (e) {
      apply(!value);
      _snack(e);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('${chat.title} — စီမံခန့်ခွဲမှု')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 40),
              children: [
                ListTile(
                  leading: TgAvatar(
                    name: chat.title,
                    photoPath: chat.photoPath,
                    miniThumb: chat.miniThumb,
                    size: 48,
                  ),
                  title: Text(chat.title),
                  subtitle: Text(
                    [
                      chat.isChannel ? 'ချန်နယ်' : 'အုပ်စု',
                      if (_memberCount > 0) 'အဖွဲ့ဝင် $_memberCount',
                      if (_description.isNotEmpty) _description,
                    ].join(' · '),
                  ),
                ),
                const SizedBox(height: 12),
                Card(
                  child: Column(
                    children: [
                      if (chat.isChannel)
                        SwitchListTile(
                          title: const Text('Post မှာ နာမည် လက်မှတ်ထိုးမယ်'),
                          subtitle: const Text('Sign messages'),
                          value: _signMessages,
                          onChanged: (v) => _toggle(
                            v,
                            (x) => tg.toggleSignMessages(chat.id, x),
                            (x) => setState(() => _signMessages = x),
                          ),
                        ),
                      SwitchListTile(
                        title: const Text('Content ကာကွယ်မယ်'),
                        subtitle: const Text(
                          'Forward / screenshot ကန့်သတ် (protect content)',
                        ),
                        value: _protectContent,
                        onChanged: (v) => _toggle(
                          v,
                          (x) => tg.toggleProtectContent(chat.id, x),
                          (x) => setState(() => _protectContent = x),
                        ),
                      ),
                      SwitchListTile(
                        title: const Text('ဝင်ခွင့် တောင်းခံရမယ်'),
                        subtitle: const Text('Join by request'),
                        value: _joinByRequest,
                        onChanged: (v) => _toggle(
                          v,
                          (x) => tg.toggleJoinByRequest(chat.id, x),
                          (x) => setState(() => _joinByRequest = x),
                        ),
                      ),
                      if (chat.isChannel)
                        SwitchListTile(
                          title: const Text('ဝင်ပြီးမှ စာပို့ခွင့်'),
                          subtitle: const Text('Join to send'),
                          value: _joinToSend,
                          onChanged: (v) => _toggle(
                            v,
                            (x) => tg.toggleJoinToSend(chat.id, x),
                            (x) => setState(() => _joinToSend = x),
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
                Card(
                  child: Column(
                    children: [
                      ListTile(
                        leading: const Icon(Icons.person_add_outlined, size: 21),
                        title: const Text('ဝင်ခွင့် တောင်းဆိုမှုများ'),
                        trailing: const Icon(Icons.chevron_right, size: 20),
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) =>
                                _JoinRequestsScreen(telegram: tg, chat: chat),
                          ),
                        ),
                      ),
                      const Divider(indent: 52),
                      ListTile(
                        leading: const Icon(Icons.history_outlined, size: 21),
                        title: const Text('Admin log (မှတ်တမ်း)'),
                        trailing: const Icon(Icons.chevron_right, size: 20),
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) =>
                                _AdminLogScreen(telegram: tg, chat: chat),
                          ),
                        ),
                      ),
                      const Divider(indent: 52),
                      ListTile(
                        leading: const Icon(Icons.group_outlined, size: 21),
                        title: const Text('အဖွဲ့ဝင်များ'),
                        trailing: const Icon(Icons.chevron_right, size: 20),
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) =>
                                _MembersScreen(telegram: tg, chat: chat),
                          ),
                        ),
                      ),
                      const Divider(indent: 52),
                      ListTile(
                        leading: const Icon(Icons.link_outlined, size: 21),
                        title: const Text('Invite link ဖန်တီးမယ်'),
                        onTap: () async {
                          final link = await tg.createInviteLink(chat.id);
                          if (link == null || link.isEmpty) {
                            _snack('Invite link ဖန်တီးလို့ မရပါ (admin ဖြစ်ရပါမယ်)');
                            return;
                          }
                          await Clipboard.setData(ClipboardData(text: link));
                          _snack('Invite link ကူးယူပြီးပါပြီ: $link');
                        },
                      ),
                      const Divider(indent: 52),
                      ListTile(
                        leading: const Icon(Icons.timer_outlined, size: 21),
                        title: const Text('Slow mode'),
                        onTap: _slowMode,
                      ),
                    ],
                  ),
                ),
              ],
            ),
    );
  }

  Future<void> _slowMode() async {
    final seconds = await showModalBottomSheet<int>(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final (label, value) in [
              ('ပိတ်မယ်', 0),
              ('၁၀ စက္ကန့်', 10),
              ('၃၀ စက္ကန့်', 30),
              ('၁ မိနစ်', 60),
              ('၅ မိနစ်', 300),
              ('၁၅ မိနစ်', 900),
              ('၁ နာရီ', 3600),
            ])
              ListTile(
                title: Text(label),
                onTap: () => Navigator.pop(ctx, value),
              ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
    if (seconds == null) return;
    try {
      await tg.setSlowMode(chat.id, seconds);
      _snack('Slow mode သတ်မှတ်ပြီးပါပြီ');
    } catch (e) {
      _snack(e);
    }
  }
}

class _JoinRequestsScreen extends StatefulWidget {
  final TelegramService telegram;
  final TgChat chat;
  const _JoinRequestsScreen({required this.telegram, required this.chat});

  @override
  State<_JoinRequestsScreen> createState() => _JoinRequestsScreenState();
}

class _JoinRequestsScreenState extends State<_JoinRequestsScreen> {
  List<Map<String, dynamic>>? _requests;
  final Map<int, TgUser?> _users = {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final requests = await widget.telegram.chatJoinRequests(widget.chat.id);
    for (final r in requests) {
      final uid = (r['user_id'] as num?)?.toInt() ?? 0;
      if (uid != 0) _users[uid] = await widget.telegram.ensureUser(uid);
    }
    if (mounted) setState(() => _requests = requests);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('ဝင်ခွင့် တောင်းဆိုမှုများ')),
      body: _requests == null
          ? const Center(child: CircularProgressIndicator())
          : _requests!.isEmpty
          ? const Center(child: Text('တောင်းဆိုမှု မရှိပါ'))
          : ListView.builder(
              itemCount: _requests!.length,
              itemBuilder: (ctx, i) {
                final r = _requests![i];
                final uid = (r['user_id'] as num?)?.toInt() ?? 0;
                final user = _users[uid];
                final bio = '${r['bio'] ?? ''}';
                return ListTile(
                  leading: TgAvatar(
                    name: user?.displayName ?? '?',
                    photoPath: user?.photoPath,
                    miniThumb: user?.miniThumb,
                    size: 44,
                  ),
                  title: Text(user?.displayName ?? 'အသုံးပြုသူ $uid'),
                  subtitle: bio.isNotEmpty ? Text(bio) : null,
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      IconButton(
                        icon: const Icon(Icons.check, color: Colors.green),
                        tooltip: 'လက်ခံမယ်',
                        onPressed: () => _process(uid, true),
                      ),
                      IconButton(
                        icon: const Icon(Icons.close, color: Colors.red),
                        tooltip: 'ငြင်းမယ်',
                        onPressed: () => _process(uid, false),
                      ),
                    ],
                  ),
                );
              },
            ),
    );
  }

  Future<void> _process(int userId, bool approve) async {
    try {
      await widget.telegram.processJoinRequest(
        widget.chat.id,
        userId,
        approve,
      );
      if (mounted) {
        setState(
          () => _requests!.removeWhere(
            (r) => (r['user_id'] as num?)?.toInt() == userId,
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e is TgException ? e.burmese : '$e')),
        );
      }
    }
  }
}

class _AdminLogScreen extends StatefulWidget {
  final TelegramService telegram;
  final TgChat chat;
  const _AdminLogScreen({required this.telegram, required this.chat});

  @override
  State<_AdminLogScreen> createState() => _AdminLogScreenState();
}

class _AdminLogScreenState extends State<_AdminLogScreen> {
  List<Map<String, dynamic>>? _events;

  @override
  void initState() {
    super.initState();
    widget.telegram.chatEventLog(widget.chat.id).then((events) {
      if (mounted) setState(() => _events = events);
    });
  }

  String _label(Map<String, dynamic> event) {
    final action = event['action'];
    final type = action is Map ? '${action['@type']}' : '';
    return switch (type) {
      'chatEventMessageEdited' => 'မက်ဆေ့ချ် ပြင်လိုက်တယ်',
      'chatEventMessageDeleted' => 'မက်ဆေ့ချ် ဖျက်လိုက်တယ်',
      'chatEventMessagePinned' => 'မက်ဆေ့ချ် pin လုပ်လိုက်တယ်',
      'chatEventMessageUnpinned' => 'Pin ဖြုတ်လိုက်တယ်',
      'chatEventMemberJoined' => 'အဖွဲ့ဝင် အသစ် ဝင်လာတယ်',
      'chatEventMemberLeft' => 'အဖွဲ့ဝင် ထွက်သွားတယ်',
      'chatEventMemberInvited' => 'အဖွဲ့ဝင် ဖိတ်လိုက်တယ်',
      'chatEventMemberPromoted' => 'Admin ရာထူး ပေးလိုက်တယ်',
      'chatEventMemberRestricted' => 'အဖွဲ့ဝင် ကန့်သတ်လိုက်တယ်',
      'chatEventTitleChanged' => 'နာမည် ပြောင်းလိုက်တယ်',
      'chatEventDescriptionChanged' => 'ဖော်ပြချက် ပြောင်းလိုက်တယ်',
      'chatEventPhotoChanged' => 'ပုံ ပြောင်းလိုက်တယ်',
      'chatEventInvitesToggled' => 'Invite ဆက်တင် ပြောင်းလိုက်တယ်',
      'chatEventSignMessagesToggled' => 'Sign messages ပြောင်းလိုက်တယ်',
      'chatEventSlowModeDelayChanged' => 'Slow mode ပြောင်းလိုက်တယ်',
      'chatEventHasProtectedContentToggled' =>
        'Protect content ပြောင်းလိုက်တယ်',
      _ => type.replaceFirst('chatEvent', ''),
    };
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Admin log')),
      body: _events == null
          ? const Center(child: CircularProgressIndicator())
          : _events!.isEmpty
          ? const Center(child: Text('မှတ်တမ်း မရှိပါ (admin ဖြစ်မှ မြင်ရပါမယ်)'))
          : ListView.builder(
              itemCount: _events!.length,
              itemBuilder: (ctx, i) {
                final event = _events![i];
                final date = (event['date'] as num?)?.toInt() ?? 0;
                final dt = DateTime.fromMillisecondsSinceEpoch(date * 1000);
                return ListTile(
                  leading: const Icon(Icons.history_outlined, size: 21),
                  title: Text(_label(event)),
                  subtitle: Text(
                    '${dt.day}/${dt.month}/${dt.year} '
                    '${dt.hour.toString().padLeft(2, '0')}:'
                    '${dt.minute.toString().padLeft(2, '0')}',
                  ),
                );
              },
            ),
    );
  }
}

class _MembersScreen extends StatefulWidget {
  final TelegramService telegram;
  final TgChat chat;
  const _MembersScreen({required this.telegram, required this.chat});

  @override
  State<_MembersScreen> createState() => _MembersScreenState();
}

class _MembersScreenState extends State<_MembersScreen> {
  List<TgUser>? _members;

  @override
  void initState() {
    super.initState();
    widget.telegram.chatMembers(widget.chat.id).then((members) {
      if (mounted) setState(() => _members = members);
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('အဖွဲ့ဝင်များ')),
      body: _members == null
          ? const Center(child: CircularProgressIndicator())
          : _members!.isEmpty
          ? const Center(child: Text('အဖွဲ့ဝင် စာရင်း မရပါ'))
          : ListView.builder(
              itemCount: _members!.length,
              itemBuilder: (ctx, i) {
                final user = _members![i];
                return ListTile(
                  leading: TgAvatar(
                    name: user.displayName,
                    photoPath: user.photoPath,
                    miniThumb: user.miniThumb,
                    size: 44,
                    online: user.isOnline,
                  ),
                  title: Text(user.displayName),
                  subtitle: Text(
                    user.username.isNotEmpty
                        ? '@${user.username}'
                        : user.isOnline
                        ? 'online'
                        : '',
                  ),
                );
              },
            ),
    );
  }
}
