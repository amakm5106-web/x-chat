import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api.dart';
import 'config.dart';
import 'phoosar.dart';
import 'settings_tg.dart';
import 'store.dart';
import 'telegram.dart';
import 'telegram_ui.dart' show TgAvatar, TelegramChatScreen, openContactsScreen;
import 'theme.dart';

// ---------------------------------------------------------------------------
// Profile tab (PhooSar account)
// ---------------------------------------------------------------------------
class ProfileTab extends StatefulWidget {
  final PhooSarSession session;
  final TelegramService telegram;
  const ProfileTab({super.key, required this.session, required this.telegram});
  @override
  State<ProfileTab> createState() => _ProfileTabState();
}

class _ProfileTabState extends State<ProfileTab> {
  String _bio = '';
  @override
  void initState() {
    super.initState();
    final me = widget.telegram.me;
    if (me != null) {
      widget.telegram.ensureUserPhoto(me);
      widget.telegram.userFullInfo(me.id).then((info) {
        if (mounted) setState(() => _bio = info.bio);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tg = widget.telegram;
    return Column(
      children: [
        const FrostedHeader(title: 'ပရိုဖိုင်'),
        Expanded(
          child: ListenableBuilder(
            listenable: tg,
            builder: (context, _) {
              final me = tg.me;
              if (!tg.isReady || me == null) {
                return const Center(
                  child: Padding(
                    padding: EdgeInsets.all(32),
                    child: Text(
                      'Chat tab မှာ Telegram အကောင့် ဝင်ထားမှ Profile ပေါ်ပါမယ်',
                      textAlign: TextAlign.center,
                    ),
                  ),
                );
              }
              return ListView(
                padding: const EdgeInsets.fromLTRB(16, 18, 16, 96),
                children: [
                  Center(
                    child: TgAvatar(
                      name: me.displayName,
                      photoPath: me.photoPath,
                      miniThumb: me.miniThumb,
                      size: 104,
                      online: true,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    me.displayName,
                    textAlign: TextAlign.center,
                    style: theme.textTheme.titleLarge,
                  ),
                  Text(
                    'online',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: 18),
                  Card(
                    child: Column(
                      children: [
                        if (me.phoneNumber.isNotEmpty)
                          ListTile(
                            leading: const Icon(Icons.phone_outlined, size: 21),
                            title: Text(me.phoneNumber),
                            subtitle: const Text('ဖုန်းနံပါတ်'),
                          ),
                        if (me.username.isNotEmpty)
                          ListTile(
                            leading: const Icon(Icons.alternate_email, size: 21),
                            title: Text('@${me.username}'),
                            subtitle: const Text('Username'),
                          ),
                        if (_bio.isNotEmpty)
                          ListTile(
                            leading: const Icon(Icons.info_outline, size: 21),
                            title: Text(_bio),
                            subtitle: const Text('ကိုယ့်အကြောင်း'),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                  Card(
                    child: Column(
                      children: [
                        ListTile(
                          leading: const Icon(Icons.edit_outlined, size: 21),
                          title: const Text('အချက်အလက် ပြင်မယ်'),
                          trailing: const Icon(Icons.chevron_right, size: 20),
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute<void>(
                              builder: (_) =>
                                  TgProfileEditScreen(telegram: tg),
                            ),
                          ),
                        ),
                        const Divider(indent: 52),
                        ListTile(
                          leading: const Icon(
                            Icons.contacts_outlined,
                            size: 21,
                          ),
                          title: const Text('အဆက်အသွယ်'),
                          trailing: const Icon(Icons.chevron_right, size: 20),
                          onTap: () => openContactsScreen(context, tg),
                        ),
                        const Divider(indent: 52),
                        ListTile(
                          leading: const Icon(Icons.bookmark_outline, size: 21),
                          title: const Text('Saved Messages'),
                          trailing: const Icon(Icons.chevron_right, size: 20),
                          onTap: () async {
                            final saved = await tg.createPrivateChat(me.id);
                            if (context.mounted) {
                              Navigator.of(context).push(
                                MaterialPageRoute<void>(
                                  builder: (_) => TelegramChatScreen(
                                    telegram: tg,
                                    chat: saved,
                                  ),
                                ),
                              );
                            }
                          },
                        ),
                      ],
                    ),
                  ),
                ],
              );
            },
          ),
        ),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// Settings tab
// ---------------------------------------------------------------------------
class SettingsTab extends StatelessWidget {
  final RemoteConfig config;
  final TelegramService telegram;
  final String themeMode;
  final String accentId;
  final ValueChanged<String> onThemeMode;
  final ValueChanged<String> onAccent;
  final VoidCallback onCheckUpdate;

  const SettingsTab({
    super.key,
    required this.config,
    required this.telegram,
    required this.themeMode,
    required this.accentId,
    required this.onThemeMode,
    required this.onAccent,
    required this.onCheckUpdate,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(
      children: [
        const FrostedHeader(title: 'ဆက်တင်'),
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 96),
            children: [
              _sectionLabel(context, 'Telegram account'),
              Card(
                child: ListenableBuilder(
                  listenable: telegram,
                  builder: (context, _) {
                    final me = telegram.me;
                    if (telegram.isReady && me != null) {
                      return Column(
                        children: [
                          ListTile(
                            leading: TgAvatar(
                              name: me.displayName,
                              photoPath: me.photoPath,
                              miniThumb: me.miniThumb,
                            ),
                            title: Text(me.displayName),
                            subtitle: Text(
                              me.username.isNotEmpty
                                  ? '@${me.username}'
                                  : me.phoneNumber,
                            ),
                          ),
                          const Divider(indent: 52),
                          ListTile(
                            leading: const Icon(
                              Icons.person_outline,
                              size: 21,
                            ),
                            title: const Text('Telegram ပရိုဖိုင် ပြင်မယ်'),
                            subtitle: const Text('နာမည်၊ Bio၊ Username၊ ပုံ'),
                            trailing: const Icon(
                              Icons.chevron_right,
                              size: 20,
                            ),
                            onTap: () => Navigator.of(context).push(
                              MaterialPageRoute<void>(
                                builder: (_) =>
                                    TgProfileEditScreen(telegram: telegram),
                              ),
                            ),
                          ),
                          const Divider(indent: 52),
                          ListTile(
                            leading: const Icon(
                              Icons.privacy_tip_outlined,
                              size: 21,
                            ),
                            title: const Text('Privacy နှင့် လုံခြုံရေး'),
                            subtitle: const Text(
                              'Last Seen၊ ဖုန်း၊ Block၊ စက်များ',
                            ),
                            trailing: const Icon(
                              Icons.chevron_right,
                              size: 20,
                            ),
                            onTap: () => Navigator.of(context).push(
                              MaterialPageRoute<void>(
                                builder: (_) =>
                                    TgPrivacyScreen(telegram: telegram),
                              ),
                            ),
                          ),
                          const Divider(indent: 52),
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
                              try {
                                await telegram.logOut();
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
                          ),
                        ],
                      );
                    }
                    return ListTile(
                      leading: const Icon(Icons.chat_bubble_outline, size: 21),
                      title: const Text('Telegram မဝင်ရသေးပါ'),
                      subtitle: Text(
                        telegram.authState == TgAuthState.missingCredentials
                            ? 'api_id/api_hash မပါတဲ့ build ဖြစ်နေပါတယ်'
                            : 'Chat များ tab ကနေ ဖုန်းနံပါတ်နဲ့ ဝင်ပါ',
                      ),
                    );
                  },
                ),
              ),
              const SizedBox(height: 18),
              _sectionLabel(context, 'အဆက်အသွယ်'),
              Card(
                child: ListTile(
                  leading: const Icon(Icons.contacts_outlined, size: 21),
                  title: const Text('အဆက်အသွယ်'),
                  subtitle: const Text('Telegram အဆက်အသွယ် စာရင်း ကြည့်မယ်'),
                  trailing: const Icon(Icons.chevron_right, size: 20),
                  onTap: () => openContactsScreen(context, telegram),
                ),
              ),
              const SizedBox(height: 18),
              _sectionLabel(context, 'Premium / Stars / Storage'),
              Card(
                child: Column(
                  children: [
                    ListTile(
                      leading: const Icon(Icons.workspace_premium_outlined, size: 21),
                      title: const Text('Telegram Premium'),
                      subtitle: Text(
                        telegram.me?.isPremium == true
                            ? 'Premium ရှိပါတယ်'
                            : 'Premium မရှိသေးပါ',
                      ),
                    ),
                    const Divider(indent: 52),
                    ListTile(
                      leading: const Icon(Icons.star_outline, size: 21),
                      title: const Text('Stars လက်ကျန်'),
                      trailing: const Icon(Icons.chevron_right, size: 20),
                      onTap: () async {
                        final stars = await telegram.starBalance();
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(content: Text('Stars: $stars')),
                          );
                        }
                      },
                    ),
                    const Divider(indent: 52),
                    ListTile(
                      leading: const Icon(Icons.storage_outlined, size: 21),
                      title: const Text('Data နှင့် Storage'),
                      subtitle: const Text('အသုံးပြုထားတဲ့ ပမာဏ / ရှင်းမယ်'),
                      trailing: const Icon(Icons.chevron_right, size: 20),
                      onTap: () async {
                        final bytes = await telegram.storageSizeBytes();
                        if (!context.mounted) return;
                        final mb = (bytes / 1048576).toStringAsFixed(1);
                        final clear = await showDialog<bool>(
                          context: context,
                          builder: (ctx) => AlertDialog(
                            title: const Text('Storage'),
                            content: Text('Cache $mb MB သုံးထားပါတယ်။ ရှင်းမလား?'),
                            actions: [
                              TextButton(
                                onPressed: () => Navigator.pop(ctx, false),
                                child: const Text('မရှင်းဘူး'),
                              ),
                              FilledButton(
                                onPressed: () => Navigator.pop(ctx, true),
                                child: const Text('ရှင်းမယ်'),
                              ),
                            ],
                          ),
                        );
                        if (clear == true) {
                          try {
                            await telegram.optimizeStorage();
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text('Storage ရှင်းပြီးပါပြီ'),
                                ),
                              );
                            }
                          } catch (e) {
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(content: Text('$e')),
                              );
                            }
                          }
                        }
                      },
                    ),
                    const Divider(indent: 52),
                    ListTile(
                      leading: const Icon(Icons.vpn_lock_outlined, size: 21),
                      title: const Text('MTProto Proxy'),
                      subtitle: const Text('Proxy server ထည့်မယ်'),
                      trailing: const Icon(Icons.chevron_right, size: 20),
                      onTap: () => _addProxy(context, telegram),
                    ),
                    const Divider(indent: 52),
                    ListTile(
                      leading: const Icon(Icons.timer_outlined, size: 21),
                      title: const Text('Auto-delete (အားလုံး)'),
                      subtitle: const Text('Chat အသစ်တွေအတွက် မူရင်း'),
                      trailing: const Icon(Icons.chevron_right, size: 20),
                      onTap: () => _globalAutoDelete(context, telegram),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 18),
              _sectionLabel(context, 'အသွင်အပြင်'),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('အလင်း / အမှောင်'),
                      const SizedBox(height: 8),
                      SegmentedButton<String>(
                        segments: const [
                          ButtonSegment(
                            value: 'auto',
                            label: Text('အလိုအလျောက်'),
                          ),
                          ButtonSegment(value: 'light', label: Text('အလင်း')),
                          ButtonSegment(value: 'dark', label: Text('အမှောင်')),
                        ],
                        selected: {themeMode},
                        onSelectionChanged: (s) => onThemeMode(s.first),
                        showSelectedIcon: false,
                      ),
                      const SizedBox(height: 16),
                      const Text('အရောင်'),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 10,
                        children: [
                          for (final a in accentOptions)
                            Tooltip(
                              message: a.label,
                              child: InkWell(
                                customBorder: const CircleBorder(),
                                onTap: () => onAccent(a.id),
                                child: Container(
                                  width: 40,
                                  height: 40,
                                  decoration: BoxDecoration(
                                    shape: BoxShape.circle,
                                    color: theme.brightness == Brightness.dark
                                        ? a.dark
                                        : a.light,
                                    border: Border.all(
                                      color: accentId == a.id
                                          ? theme.colorScheme.onSurface
                                          : Colors.transparent,
                                      width: 2.5,
                                    ),
                                  ),
                                  child: accentId == a.id
                                      ? Icon(
                                          Icons.check,
                                          size: 20,
                                          color:
                                              theme.brightness ==
                                                  Brightness.dark
                                              ? Colors.black
                                              : Colors.white,
                                        )
                                      : null,
                                ),
                              ),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 18),
              _sectionLabel(context, 'အကောင့်များ / Quick replies'),
              Card(
                child: Column(
                  children: [
                    ListTile(
                      leading: const Icon(Icons.switch_account_outlined, size: 21),
                      title: const Text('အကောင့် ပြောင်းမယ်'),
                      subtitle: Text('လက်ရှိ: ${Store.activeAccount}'),
                      trailing: const Icon(Icons.chevron_right, size: 20),
                      onTap: () => _accountSwitcher(context),
                    ),
                    const Divider(indent: 52),
                    ListTile(
                      leading: const Icon(Icons.quickreply_outlined, size: 21),
                      title: const Text('Quick replies'),
                      subtitle: Text(Store.quickReplies.join(' · ')),
                      trailing: const Icon(Icons.chevron_right, size: 20),
                      onTap: () => _editQuickReplies(context),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 18),
              _sectionLabel(context, 'Wallpaper / Font / Night'),
              const Card(child: _AppearanceExtras()),
              const SizedBox(height: 18),
              _sectionLabel(context, 'Accessibility / Power / Auto-download'),
              Card(child: _AccessPowerTile(telegram: telegram)),
              const SizedBox(height: 18),
              _sectionLabel(context, 'Gift / Business'),
              Card(
                child: Column(
                  children: [
                    ListTile(
                      leading: const Icon(Icons.card_giftcard_outlined, size: 21),
                      title: const Text('Gift'),
                      subtitle: const Text('Stars gift ပို့ခြင်း'),
                      trailing: const Icon(Icons.chevron_right, size: 20),
                      onTap: () => _honestLimit(
                        context,
                        'Gift',
                        'Gift ပို့တာကို APK မှာ မလုပ်နိုင်သေးပါ။ '
                            'Telegram official app မှာ Stars နဲ့ gift ပို့နိုင်ပါတယ်။',
                      ),
                    ),
                    const Divider(indent: 52),
                    ListTile(
                      leading: const Icon(Icons.business_outlined, size: 21),
                      title: const Text('Telegram Business'),
                      subtitle: const Text('Business ဆက်တင်များ'),
                      trailing: const Icon(Icons.chevron_right, size: 20),
                      onTap: () => _honestLimit(
                        context,
                        'Telegram Business',
                        'Business ဆက်တင် (greeting, away message, '
                            'quick replies server) ကို APK မှာ မပြင်နိုင်သေးပါ။ '
                            'Official app မှာ ပြင်ထားတာတွေ ဒီမှာ အလုပ်လုပ်ပါမယ်။',
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 18),
              _sectionLabel(context, 'လုံခြုံရေး'),
              Card(child: _PasscodeTile()),
              const SizedBox(height: 18),
              _sectionLabel(context, 'App အကြောင်း'),
              Card(
                child: Column(
                  children: [
                    ListTile(
                      leading: const Icon(Icons.info_outline, size: 21),
                      title: const Text('X Chat'),
                      subtitle: const Text('Based on Telegram API'),
                      trailing: Text(
                        'v${RemoteConfig.appVersion}',
                        style: TextStyle(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ),
                    const Divider(indent: 52),
                    ListTile(
                      leading: const Icon(
                        Icons.system_update_outlined,
                        size: 21,
                      ),
                      title: const Text('Update စစ်မယ်'),
                      subtitle: Text(
                        config.updateAvailable
                            ? 'Version အသစ် ${config.latestVersion} ရနေပါပြီ'
                            : 'နောက်ဆုံး version သုံးနေပါတယ်',
                      ),
                      trailing: const Icon(Icons.chevron_right, size: 20),
                      onTap: onCheckUpdate,
                    ),
                    const Divider(indent: 52),
                    ListTile(
                      leading: const Icon(Icons.language_outlined, size: 21),
                      title: const Text('Web version'),
                      subtitle: const Text('xchat-mm.pages.dev'),
                      trailing: const Icon(Icons.open_in_new, size: 19),
                      onTap: () => launchUrl(
                        Uri.parse('https://xchat-mm.pages.dev'),
                        mode: LaunchMode.externalApplication,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _sectionLabel(BuildContext context, String text) => Padding(
    padding: const EdgeInsets.only(left: 4, bottom: 8),
    child: Text(
      text,
      style: TextStyle(
        fontSize: 13,
        fontWeight: FontWeight.w600,
        color: Theme.of(context).colorScheme.onSurfaceVariant,
      ),
    ),
  );
}

class _PasscodeTile extends StatefulWidget {
  @override
  State<_PasscodeTile> createState() => _PasscodeTileState();
}

class _PasscodeTileState extends State<_PasscodeTile> {
  @override
  Widget build(BuildContext context) {
    final has = Store.hasPasscode;
    return ListTile(
      leading: const Icon(Icons.lock_outline, size: 21),
      title: const Text('Passcode'),
      subtitle: Text(
        has ? 'ဖွင့်ထားတယ် — app ဖွင့်တိုင်း တောင်းမယ်' : 'ပိတ်ထားတယ်',
      ),
      trailing: Switch(
        value: has,
        onChanged: (v) async {
          if (v) {
            final pin = await showPinDialog(
              context,
              title: 'Passcode အသစ် သတ်မှတ်ပါ',
            );
            if (pin == null) return;
            final again = await showPinDialog(
              context,
              title: 'Passcode ကို ထပ်ရိုက်ပါ',
            );
            if (again == null || !context.mounted) return;
            if (pin != again) {
              showError(
                context,
                ApiException('Passcode နှစ်ခု မတူပါ၊ ထပ်စမ်းပါ', 400),
              );
              return;
            }
            await Store.setPasscode(pin);
          } else {
            final pin = await showPinDialog(
              context,
              title: 'လက်ရှိ Passcode ရိုက်ပါ',
            );
            if (pin == null || !context.mounted) return;
            if (!Store.checkPasscode(pin)) {
              showError(context, ApiException('Passcode မှားနေတယ်', 401));
              return;
            }
            await Store.clearPasscode();
          }
          if (mounted) setState(() {});
        },
      ),
    );
  }
}

/// 4-digit PIN entry dialog. Returns null when cancelled.
Future<String?> showPinDialog(BuildContext context, {required String title}) {
  final controller = TextEditingController();
  return showDialog<String>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: TextField(
        controller: controller,
        keyboardType: TextInputType.number,
        obscureText: true,
        maxLength: 4,
        autofocus: true,
        textAlign: TextAlign.center,
        style: const TextStyle(fontSize: 26, letterSpacing: 12),
        decoration: const InputDecoration(counterText: '', hintText: '••••'),
        onChanged: (v) {
          if (v.length == 4) Navigator.pop(ctx, v);
        },
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(ctx),
          child: const Text('မလုပ်ဘူး'),
        ),
      ],
    ),
  );
}


Future<void> _addProxy(BuildContext context, TelegramService telegram) async {
  final server = TextEditingController();
  final port = TextEditingController(text: '443');
  final secret = TextEditingController();
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('MTProto Proxy'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: server,
            decoration: const InputDecoration(labelText: 'Server'),
          ),
          TextField(
            controller: port,
            keyboardType: TextInputType.number,
            decoration: const InputDecoration(labelText: 'Port'),
          ),
          TextField(
            controller: secret,
            decoration: const InputDecoration(labelText: 'Secret'),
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
          child: const Text('ထည့်မယ်'),
        ),
      ],
    ),
  );
  if (ok != true) return;
  try {
    await telegram.addMtprotoProxy(
      server.text.trim(),
      int.tryParse(port.text.trim()) ?? 443,
      secret.text.trim(),
    );
    if (context.mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Proxy ထည့်ပြီး ဖွင့်ပြီးပါပြီ')));
    }
  } catch (e) {
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e is TgException ? e.burmese : '$e')),
      );
    }
  }
}

Future<void> _globalAutoDelete(
  BuildContext context,
  TelegramService telegram,
) async {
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
            ('၁ ရက်', 86400),
            ('၁ ပတ်', 604800),
            ('၁ လ', 2678400),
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
    await telegram.setGlobalAutoDelete(seconds);
    if (context.mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('သတ်မှတ်ပြီးပါပြီ')));
    }
  } catch (e) {
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e is TgException ? e.burmese : '$e')),
      );
    }
  }
}


void _honestLimit(BuildContext context, String title, String body) {
  showDialog<void>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: Text(body),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(ctx),
          child: const Text('ပိတ်မယ်'),
        ),
      ],
    ),
  );
}

Future<void> _accountSwitcher(BuildContext context) async {
  final accounts = Store.accounts;
  final active = Store.activeAccount;
  await showModalBottomSheet<void>(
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
              'အကောင့်များ',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
            ),
          ),
          for (final account in accounts)
            ListTile(
              leading: const Icon(Icons.person_outline, size: 21),
              title: Text(account == 'main' ? 'အဓိက အကောင့်' : account),
              trailing: account == active
                  ? const Icon(Icons.check, size: 20)
                  : null,
              onTap: () async {
                Navigator.pop(ctx);
                if (account == active) return;
                await Store.setActiveAccount(account);
                if (context.mounted) {
                  showDialog<void>(
                    context: context,
                    builder: (d) => AlertDialog(
                      title: const Text('အကောင့် ပြောင်းပြီးပါပြီ'),
                      content: const Text(
                        'App ကို ပိတ်ပြီး ပြန်ဖွင့်ရင် အကောင့်အသစ်နဲ့ ဝင်ပါမယ်။',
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
              },
            ),
          ListTile(
            leading: const Icon(Icons.person_add_outlined, size: 21),
            title: const Text('အကောင့် အသစ် ထည့်မယ်'),
            onTap: () async {
              Navigator.pop(ctx);
              final id = 'account${accounts.length + 1}';
              await Store.setAccounts([...accounts, id]);
              await Store.setActiveAccount(id);
              if (context.mounted) {
                showDialog<void>(
                  context: context,
                  builder: (d) => AlertDialog(
                    title: const Text('အကောင့် အသစ်'),
                    content: const Text(
                      'App ကို ပိတ်ပြီး ပြန်ဖွင့်ရင် အကောင့်အသစ် login '
                      'လုပ်နိုင်ပါမယ်။ အကောင့်ဟောင်း session မပျက်ပါ။',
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
            },
          ),
          const SizedBox(height: 8),
        ],
      ),
    ),
  );
}

Future<void> _editQuickReplies(BuildContext context) async {
  final controller = TextEditingController(
    text: Store.quickReplies.join('\n'),
  );
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('Quick replies'),
      content: TextField(
        controller: controller,
        maxLines: 6,
        decoration: const InputDecoration(
          hintText: 'တစ်ကြောင်းကို တစ်ခုစီ ရေးပါ',
          border: OutlineInputBorder(),
        ),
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
  await Store.setQuickReplies(
    controller.text.split('\n').map((e) => e.trim()).where((e) => e.isNotEmpty).toList(),
  );
  if (context.mounted) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(const SnackBar(content: Text('Quick replies သိမ်းပြီးပါပြီ')));
  }
}

class _AppearanceExtras extends StatefulWidget {
  const _AppearanceExtras();

  @override
  State<_AppearanceExtras> createState() => _AppearanceExtrasState();
}

class _AppearanceExtrasState extends State<_AppearanceExtras> {
  static const _wallpapers = [
    ('default', 'မူရင်း'),
    ('sand', 'သဲ'),
    ('sage', 'အစိမ်း'),
    ('slate', 'အပြာ'),
    ('rose', 'ပန်းရောင်'),
  ];

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Chat wallpaper'),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            children: [
              for (final (id, label) in _wallpapers)
                ChoiceChip(
                  label: Text(label),
                  selected: Store.wallpaper == id,
                  onSelected: (_) async {
                    await Store.setWallpaper(id);
                    if (mounted) setState(() {});
                  },
                ),
            ],
          ),
          const SizedBox(height: 16),
          Text('စာလုံး အရွယ်အစား (${Store.fontScale.toStringAsFixed(1)}x)'),
          Slider(
            value: Store.fontScale,
            min: 0.85,
            max: 1.4,
            divisions: 11,
            onChanged: (v) async {
              await Store.setFontScale(v);
              if (mounted) setState(() {});
            },
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Night mode အချိန်သတ်မှတ်'),
            subtitle: const Text('ည ၇ နာရီ – မနက် ၇ နာရီ အမှောင်'),
            value: Store.nightSchedule,
            onChanged: (v) async {
              await Store.setNightSchedule(v);
              if (mounted) setState(() {});
            },
          ),
        ],
      ),
    );
  }
}

class _AccessPowerTile extends StatefulWidget {
  final TelegramService telegram;
  const _AccessPowerTile({required this.telegram});

  @override
  State<_AccessPowerTile> createState() => _AccessPowerTileState();
}

class _AccessPowerTileState extends State<_AccessPowerTile> {
  bool _autoPhotos = Store.autoDlPhotos;
  bool _autoVideos = Store.autoDlVideos;
  bool _autoFiles = Store.autoDlFiles;

  Future<void> _applyAutoDownload() async {
    await Store.setAutoDl(
      photos: _autoPhotos,
      videos: _autoVideos,
      files: _autoFiles,
    );
    try {
      await widget.telegram.setAutoDownload(
        photos: _autoPhotos,
        videos: _autoVideos,
        files: _autoFiles,
      );
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        SwitchListTile(
          title: const Text('Reduce motion'),
          subtitle: const Text('Animation လျှော့မယ် (accessibility)'),
          value: Store.reduceMotion,
          onChanged: (v) async {
            await Store.setReduceMotion(v);
            if (mounted) setState(() {});
          },
        ),
        SwitchListTile(
          title: const Text('Power saving'),
          subtitle: const Text('ဘက်ထရီ ချွေတာမယ် — auto-download ပိတ်'),
          value: Store.powerSaving,
          onChanged: (v) async {
            await Store.setPowerSaving(v);
            if (v) {
              setState(() {
                _autoPhotos = false;
                _autoVideos = false;
                _autoFiles = false;
              });
              await _applyAutoDownload();
            }
            if (mounted) setState(() {});
          },
        ),
        const Divider(indent: 16),
        SwitchListTile(
          title: const Text('Auto-download ဓာတ်ပုံ (group/channel အပါအဝင်၊ မူရင်း ပိတ်)'),
          value: _autoPhotos,
          onChanged: (v) {
            setState(() => _autoPhotos = v);
            _applyAutoDownload();
          },
        ),
        SwitchListTile(
          title: const Text('Auto-download ဗီဒီယို (group/channel အပါအဝင်၊ မူရင်း ပိတ်)'),
          value: _autoVideos,
          onChanged: (v) {
            setState(() => _autoVideos = v);
            _applyAutoDownload();
          },
        ),
        SwitchListTile(
          title: const Text('Auto-download ဖိုင် (group/channel အပါအဝင်၊ မူရင်း ပိတ်)'),
          value: _autoFiles,
          onChanged: (v) {
            setState(() => _autoFiles = v);
            _applyAutoDownload();
          },
        ),
      ],
    );
  }
}
