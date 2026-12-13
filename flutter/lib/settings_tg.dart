import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'media.dart';
import 'telegram.dart';
import 'telegram_ui.dart' show TgAvatar;
import 'theme.dart';

void _snack(BuildContext context, Object e) {
  if (!context.mounted) return;
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(content: Text(e is TgException ? e.burmese : '$e')),
  );
}

/// Telegram profile edit: name, bio, username, profile photo.
class TgProfileEditScreen extends StatefulWidget {
  final TelegramService telegram;
  const TgProfileEditScreen({super.key, required this.telegram});

  @override
  State<TgProfileEditScreen> createState() => _TgProfileEditScreenState();
}

class _TgProfileEditScreenState extends State<TgProfileEditScreen> {
  final _first = TextEditingController();
  final _last = TextEditingController();
  final _bio = TextEditingController();
  final _username = TextEditingController();
  bool _busy = false;
  String _birthdateLabel = 'တင်နေတယ်…';

  TelegramService get tg => widget.telegram;

  @override
  void initState() {
    super.initState();
    final me = tg.me;
    if (me != null) {
      _first.text = me.firstName;
      _last.text = me.lastName;
      _username.text = me.username;
    }
    tg.myBio().then((bio) {
      if (mounted) _bio.text = bio;
    });
    tg.myBirthdate().then((bd) {
      if (!mounted) return;
      setState(
        () => _birthdateLabel = bd == null
            ? 'မသတ်မှတ်ရသေးပါ'
            : '${bd.day}/${bd.month}${bd.year > 0 ? '/${bd.year}' : ''}',
      );
    });
  }

  @override
  void dispose() {
    _first.dispose();
    _last.dispose();
    _bio.dispose();
    _username.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    try {
      await tg.setMyName(_first.text, _last.text);
      await tg.setMyBio(_bio.text);
      final me = tg.me;
      if (me != null && _username.text.trim() != me.username) {
        await tg.setMyUsername(_username.text);
      }
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('သိမ်းပြီးပါပြီ')));
        Navigator.of(context).pop();
      }
    } catch (e) {
      _snack(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _editBirthdate() async {
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      initialDate: DateTime(now.year - 25, 1, 1),
      firstDate: DateTime(1900),
      lastDate: now,
    );
    if (date == null) return;
    try {
      await tg.setMyBirthdate(date.day, date.month, date.year);
      if (mounted) {
        setState(
          () => _birthdateLabel =
              '${date.day}/${date.month}/${date.year}',
        );
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('မွေးနေ့ သိမ်းပြီးပါပြီ')));
      }
    } catch (e) {
      _snack(context, e);
    }
  }

  Future<void> _changePhoto() async {
    try {
      final picked = await NativeMedia.pickFile(mime: 'image/*');
      if (picked == null) return;
      await tg.setMyProfilePhoto(picked.path);
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('ပရိုဖိုင်ပုံ ပြောင်းပြီးပါပြီ')));
      }
    } on PlatformException catch (e) {
      _snack(context, 'ပုံ ရွေးလို့ မရပါ: ${e.message ?? e.code}');
    } catch (e) {
      _snack(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final me = tg.me;
    return Scaffold(
      appBar: AppBar(title: const Text('Telegram ပရိုဖိုင် ပြင်မယ်')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 18, 16, 40),
        children: [
          Center(
            child: InkWell(
              customBorder: const CircleBorder(),
              onTap: _changePhoto,
              child: Stack(
                children: [
                  TgAvatar(
                    name: me?.displayName ?? '',
                    photoPath: me?.photoPath,
                    miniThumb: me?.miniThumb,
                    size: 96,
                  ),
                  Positioned(
                    right: 0,
                    bottom: 0,
                    child: Container(
                      padding: const EdgeInsets.all(6),
                      decoration: BoxDecoration(
                        color: Theme.of(context).colorScheme.primary,
                        shape: BoxShape.circle,
                      ),
                      child: Icon(
                        Icons.camera_alt_outlined,
                        size: 16,
                        color: Theme.of(context).colorScheme.onPrimary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 20),
          TextField(
            controller: _first,
            decoration: const InputDecoration(
              labelText: 'နာမည်',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _last,
            decoration: const InputDecoration(
              labelText: 'မျိုးနွယ်နာမည် (last name)',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _bio,
            maxLines: 3,
            maxLength: 70,
            decoration: const InputDecoration(
              labelText: 'Bio',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _username,
            decoration: const InputDecoration(
              labelText: 'Username (@ မပါဘဲ)',
              prefixText: '@',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 12),
          ListTile(
            leading: const Icon(Icons.cake_outlined, size: 21),
            title: const Text('မွေးနေ့'),
            subtitle: Text(_birthdateLabel),
            trailing: const Icon(Icons.chevron_right, size: 20),
            onTap: _editBirthdate,
          ),
          if (me != null && me.phoneNumber.isNotEmpty) ...[
            const SizedBox(height: 12),
            ListTile(
              leading: const Icon(Icons.phone_outlined, size: 21),
              title: Text(me.phoneNumber),
              subtitle: const Text('ဖုန်းနံပါတ်'),
            ),
          ],
          const SizedBox(height: 20),
          FilledButton(
            onPressed: _busy ? null : _save,
            child: Text(_busy ? 'သိမ်းနေတယ်…' : 'သိမ်းမယ်'),
          ),
        ],
      ),
    );
  }
}

/// Privacy rules: everyone / contacts / nobody per setting.
class TgPrivacyScreen extends StatefulWidget {
  final TelegramService telegram;
  const TgPrivacyScreen({super.key, required this.telegram});

  @override
  State<TgPrivacyScreen> createState() => _TgPrivacyScreenState();
}

class _TgPrivacyScreenState extends State<TgPrivacyScreen> {
  static const _settings = [
    ('userPrivacySettingShowStatus', 'Last Seen / Online'),
    ('userPrivacySettingShowPhoneNumber', 'ဖုန်းနံပါတ်'),
    ('userPrivacySettingShowProfilePhoto', 'ပရိုဖိုင်ပုံ'),
    ('userPrivacySettingShowLinkInForwardedMessages', 'Forward လင့်ခ်'),
    ('userPrivacySettingAllowCalls', 'ဖုန်းခေါ်ဆိုမှု'),
    ('userPrivacySettingAllowFindingByPhoneNumber', 'ဖုန်းနံပါတ်နဲ့ ရှာတွေ့ခြင်း'),
  ];
  final Map<String, String?> _rules = {};
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    for (final (key, _) in _settings) {
      _rules[key] = await widget.telegram.getPrivacyRule(key);
    }
    if (mounted) setState(() => _loading = false);
  }

  String _label(String? rule) => switch (rule) {
    'everyone' => 'လူတိုင်း',
    'contacts' => 'အဆက်အသွယ်များ',
    'nobody' => 'ဘယ်သူမှ မဟုတ်',
    'custom' => 'စိတ်ကြိုက် (အခြား app မှာ ပြင်ထားတယ်)',
    _ => 'မသိရ',
  };

  Future<void> _pick(String key, String title) async {
    final choice = await showModalBottomSheet<String>(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.all(16),
              child: Text(
                title,
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            for (final (value, label) in [
              ('everyone', 'လူတိုင်း'),
              ('contacts', 'အဆက်အသွယ်များ'),
              ('nobody', 'ဘယ်သူမှ မဟုတ်'),
            ])
              ListTile(
                title: Text(label),
                trailing: _rules[key] == value
                    ? const Icon(Icons.check, size: 20)
                    : null,
                onTap: () => Navigator.pop(ctx, value),
              ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
    if (choice == null) return;
    try {
      await widget.telegram.setPrivacyRule(key, choice);
      if (mounted) setState(() => _rules[key] = choice);
    } catch (e) {
      _snack(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Privacy နှင့် လုံခြုံရေး')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 40),
              children: [
                Card(
                  child: Column(
                    children: [
                      for (var i = 0; i < _settings.length; i++) ...[
                        if (i > 0) const Divider(indent: 16),
                        ListTile(
                          title: Text(_settings[i].$2),
                          subtitle: Text(_label(_rules[_settings[i].$1])),
                          trailing: const Icon(Icons.chevron_right, size: 20),
                          onTap: () => _pick(_settings[i].$1, _settings[i].$2),
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 18),
                Card(
                  child: Column(
                    children: [
                      ListTile(
                        leading: const Icon(Icons.block_outlined, size: 21),
                        title: const Text('Block လုပ်ထားသူများ'),
                        trailing: const Icon(Icons.chevron_right, size: 20),
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) =>
                                TgBlockedScreen(telegram: widget.telegram),
                          ),
                        ),
                      ),
                      const Divider(indent: 52),
                      ListTile(
                        leading: const Icon(Icons.password_outlined, size: 21),
                        title: const Text('Two-step verification စကားဝှက်'),
                        subtitle: const Text('သတ်မှတ် / ပြောင်းမယ်'),
                        trailing: const Icon(Icons.chevron_right, size: 20),
                        onTap: () => _changeTwoStep(context),
                      ),
                      const Divider(indent: 52),
                      ListTile(
                        leading: const Icon(Icons.devices_outlined, size: 21),
                        title: const Text('ဝင်ထားသော စက်များ (Sessions)'),
                        trailing: const Icon(Icons.chevron_right, size: 20),
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) =>
                                TgSessionsScreen(telegram: widget.telegram),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
    );
  }
}

Future<void> _changeTwoStep(BuildContext context) async {
  final telegram = context
      .findAncestorWidgetOfExactType<TgPrivacyScreen>()
      ?.telegram;
  if (telegram == null) return;
  final oldPw = TextEditingController();
  final newPw = TextEditingController();
  final hint = TextEditingController();
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('Two-step စကားဝှက်'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: oldPw,
            obscureText: true,
            decoration: const InputDecoration(
              labelText: 'လက်ရှိ စကားဝှက် (မရှိရင် အလွတ်ထားပါ)',
            ),
          ),
          TextField(
            controller: newPw,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'စကားဝှက် အသစ်'),
          ),
          TextField(
            controller: hint,
            decoration: const InputDecoration(labelText: 'Hint'),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(ctx, false),
          child: const Text('မလုပ်ဘူး'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(ctx, true),
          child: const Text('သိမ်းမယ်'),
        ),
      ],
    ),
  );
  if (ok != true) return;
  try {
    await telegram.setTwoStepPassword(oldPw.text, newPw.text, hint.text);
    if (context.mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('စကားဝှက် သိမ်းပြီးပါပြီ')));
    }
  } catch (e) {
    _snack(context, e);
  }
}

class TgBlockedScreen extends StatefulWidget {
  final TelegramService telegram;
  const TgBlockedScreen({super.key, required this.telegram});

  @override
  State<TgBlockedScreen> createState() => _TgBlockedScreenState();
}

class _TgBlockedScreenState extends State<TgBlockedScreen> {
  List<TgUser>? _users;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final users = await widget.telegram.blockedUsers();
      if (mounted) setState(() => _users = users);
    } catch (e) {
      if (mounted) {
        setState(() => _error = e is TgException ? e.burmese : '$e');
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Block လုပ်ထားသူများ')),
      body: _error != null
          ? Center(child: Text(_error!))
          : _users == null
          ? const Center(child: CircularProgressIndicator())
          : _users!.isEmpty
          ? const Center(child: Text('Block လုပ်ထားသူ မရှိပါ'))
          : ListView.builder(
              itemCount: _users!.length,
              itemBuilder: (ctx, i) {
                final user = _users![i];
                return ListTile(
                  leading: TgAvatar(
                    name: user.displayName,
                    photoPath: user.photoPath,
                    miniThumb: user.miniThumb,
                    size: 44,
                  ),
                  title: Text(user.displayName),
                  subtitle: user.username.isNotEmpty
                      ? Text('@${user.username}')
                      : null,
                  trailing: TextButton(
                    child: const Text('Unblock'),
                    onPressed: () async {
                      try {
                        await widget.telegram.setUserBlocked(user.id, false);
                        if (mounted) {
                          setState(() => _users!.remove(user));
                        }
                      } catch (e) {
                        _snack(context, e);
                      }
                    },
                  ),
                );
              },
            ),
    );
  }
}

class TgSessionsScreen extends StatefulWidget {
  final TelegramService telegram;
  const TgSessionsScreen({super.key, required this.telegram});

  @override
  State<TgSessionsScreen> createState() => _TgSessionsScreenState();
}

class _TgSessionsScreenState extends State<TgSessionsScreen> {
  List<Map<String, dynamic>>? _sessions;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final sessions = await widget.telegram.activeSessions();
      if (mounted) setState(() => _sessions = sessions);
    } catch (e) {
      if (mounted) {
        setState(() => _error = e is TgException ? e.burmese : '$e');
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('ဝင်ထားသော စက်များ')),
      body: _error != null
          ? Center(child: Text(_error!))
          : _sessions == null
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 40),
              children: [
                Card(
                  child: Column(
                    children: [
                      for (var i = 0; i < _sessions!.length; i++) ...[
                        if (i > 0) const Divider(indent: 52),
                        _sessionTile(_sessions![i]),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 18),
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: XColors.danger,
                  ),
                  onPressed: () async {
                    try {
                      await widget.telegram.terminateOtherSessions();
                      await _load();
                      if (mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(
                            content: Text('အခြားစက်တွေ ထွက်ပြီးပါပြီ'),
                          ),
                        );
                      }
                    } catch (e) {
                      _snack(context, e);
                    }
                  },
                  child: const Text('အခြားစက်အားလုံး ထွက်မယ်'),
                ),
              ],
            ),
    );
  }

  Widget _sessionTile(Map<String, dynamic> s) {
    final isCurrent = s['is_current'] == true;
    final device = '${s['device_model'] ?? ''}';
    final app = '${s['application_name'] ?? ''} ${s['application_version'] ?? ''}'
        .trim();
    final location = '${s['location'] ?? ''}';
    return ListTile(
      leading: Icon(
        isCurrent ? Icons.smartphone_outlined : Icons.devices_outlined,
        size: 22,
      ),
      title: Text(device.isEmpty ? app : device),
      subtitle: Text(
        [
          if (app.isNotEmpty) app,
          if (location.isNotEmpty) location,
          if (isCurrent) 'ဒီစက်',
        ].join(' · '),
      ),
      trailing: isCurrent
          ? null
          : IconButton(
              icon: const Icon(Icons.logout, size: 20, color: XColors.danger),
              tooltip: 'ထွက်မယ်',
              onPressed: () async {
                try {
                  final id = s['id'];
                  await widget.telegram.terminateSession(
                    id is int ? id : int.tryParse('$id') ?? 0,
                  );
                  await _load();
                } catch (e) {
                  _snack(context, e);
                }
              },
            ),
    );
  }
}
