import 'dart:async';
import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api.dart';
import 'config.dart';
import 'media.dart';
import 'phoosar.dart';
import 'screens.dart';
import 'telegram.dart';
import 'telegram_ui.dart';
import 'store.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Never let startup plumbing keep the app on the splash screen: if
  // local storage fails, open with defaults anyway.
  try {
    await Store.init();
  } catch (_) {}
  // A build error in release mode shows a blank grey box by default,
  // which looks exactly like "the app won't open". Show a readable
  // Burmese fallback instead.
  ErrorWidget.builder = (details) => const Material(
    child: Center(
      child: Padding(
        padding: EdgeInsets.all(32),
        child: Text(
          'အမှားတစ်ခု ဖြစ်သွားပါတယ်။\nApp ကို ပိတ်ပြီး ပြန်ဖွင့်ကြည့်ပါ။',
          textAlign: TextAlign.center,
        ),
      ),
    ),
  );
  SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
  runApp(const XChatApp());
}

class XChatApp extends StatefulWidget {
  const XChatApp({super.key});

  @override
  State<XChatApp> createState() => _XChatAppState();
}

class _XChatAppState extends State<XChatApp> {
  String _themeMode = Store.themeMode;
  String _accentId = Store.accent;

  ThemeMode get _mode {
    if (Store.nightSchedule) {
      final hour = DateTime.now().hour;
      return (hour >= 19 || hour < 7) ? ThemeMode.dark : ThemeMode.light;
    }
    return switch (_themeMode) {
      'light' => ThemeMode.light,
      'dark' => ThemeMode.dark,
      _ => ThemeMode.system,
    };
  }

  @override
  Widget build(BuildContext context) {
    final accent = accentById(_accentId);
    return MaterialApp(
      title: 'X Chat',
      debugShowCheckedModeBanner: false,
      theme: xTheme(Brightness.light, accent),
      darkTheme: xTheme(Brightness.dark, accent),
      themeMode: _mode,
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(
          context,
        ).copyWith(
          textScaler: TextScaler.linear(Store.fontScale),
          disableAnimations: Store.reduceMotion,
        ),
        child: child ?? const SizedBox.shrink(),
      ),
      home: Shell(
        themeMode: _themeMode,
        accentId: _accentId,
        onThemeMode: (v) {
          Store.setThemeMode(v);
          setState(() => _themeMode = v);
        },
        onAccent: (v) {
          Store.setAccent(v);
          setState(() => _accentId = v);
        },
      ),
    );
  }
}

class Shell extends StatefulWidget {
  final String themeMode;
  final String accentId;
  final ValueChanged<String> onThemeMode;
  final ValueChanged<String> onAccent;
  const Shell({
    super.key,
    required this.themeMode,
    required this.accentId,
    required this.onThemeMode,
    required this.onAccent,
  });

  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> with WidgetsBindingObserver {
  int _tab = 0;
  RemoteConfig _config = RemoteConfig.fromCache();
  final PhooSarSession _session = PhooSarSession();
  final TelegramService _telegram = TelegramService(accountId: Store.activeAccount);
  bool _unlocked = !Store.hasPasscode;
  String _pinEntry = '';
  bool _pinWrong = false;

  // Bottom nav mirrors the webapp: Chat / ဖူးစာ / News / ဆက်တင် / ပရိုဖိုင်.
  // Contacts lives behind the + menu and Settings/Profile rows.
  static const _tabs = [
    (Icons.chat_bubble_outline, 'Chat'),
    (Icons.favorite_border, 'ဖူးစာ'),
    (Icons.newspaper_outlined, 'News'),
    (Icons.settings_outlined, 'ဆက်တင်'),
    (Icons.person_outline, 'ပရိုဖိုင်'),
  ];

  String _updatePromptedVersion = '';
  Timer? _configTimer;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _session.refresh();
    // Start TDLib after the first frame so the UI always paints first;
    // a native-library problem must not look like a dead splash screen.
    WidgetsBinding.instance.addPostFrameCallback((_) => _telegram.start());
    // Auto-update/config check on every launch + every 30 minutes
    // while running, so announcements/update prompts arrive in-app.
    _loadConfig();
    _configTimer = Timer.periodic(
      const Duration(minutes: 30),
      (_) => _loadConfig(),
    );
  }

  @override
  void dispose() {
    _configTimer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    _session.dispose();
    _telegram.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Re-check server config when the app comes back to the foreground so
    // announcements/flags/update prompts arrive without a reinstall.
    if (state == AppLifecycleState.resumed) _loadConfig();
  }

  Future<void> _loadConfig() async {
    final config = await RemoteConfig.fetch();
    if (config.apiBase.isNotEmpty) PhooSarApi.remoteBaseOverride = config.apiBase;
    if (!mounted) return;
    setState(() => _config = config);
    if ((config.updateAvailable || config.updateRequired) &&
        _updatePromptedVersion != config.latestVersion) {
      _updatePromptedVersion = config.latestVersion;
      _showUpdateDialog(config, forced: config.updateRequired);
    }
  }

  Future<void> _checkUpdate() async {
    final config = await RemoteConfig.fetch();
    if (config.apiBase.isNotEmpty) PhooSarApi.remoteBaseOverride = config.apiBase;
    if (!mounted) return;
    setState(() => _config = config);
    if (config.updateAvailable) {
      _updatePromptedVersion = config.latestVersion;
      _showUpdateDialog(config, forced: config.updateRequired);
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('နောက်ဆုံး version သုံးနေပါတယ်')),
      );
    }
  }

  void _showUpdateDialog(RemoteConfig config, {required bool forced}) {
    showDialog<void>(
      context: context,
      barrierDismissible: !forced,
      builder: (ctx) => AlertDialog(
        title: Text('Version အသစ် ${config.latestVersion}'),
        content: Text(
          [
            config.updateNotes.isNotEmpty
                ? config.updateNotes
                : 'X Chat version အသစ် ရနေပါပြီ။ ဒေါင်းပြီး တင်လိုက်ပါ။',
            if (config.apkUrl.isEmpty)
              'APK download link ကို server မှာ မတင်ရသေးပါ။ ခဏနေမှ ပြန်စစ်ပါ။',
          ].join('\n\n'),
        ),
        actions: [
          if (!forced)
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('နောက်မှ'),
            ),
          FilledButton(
            onPressed: config.apkUrl.isEmpty
                ? null
                : () async {
                    Navigator.pop(ctx);
                    await launchUrl(
                      Uri.parse(config.apkUrl),
                      mode: LaunchMode.externalApplication,
                    );
                  },
            child: const Text('ဒေါင်းမယ်'),
          ),
        ],
      ),
    );
  }

  void _pinDigit(String d) {
    if (_pinEntry.length >= 4) return;
    setState(() {
      _pinWrong = false;
      _pinEntry += d;
    });
    if (_pinEntry.length == 4) {
      if (Store.checkPasscode(_pinEntry)) {
        setState(() => _unlocked = true);
      } else {
        setState(() {
          _pinWrong = true;
          _pinEntry = '';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!_unlocked) return _lockScreen(context);
    if (_config.maintenance) return _maintenanceScreen(context);

    final pages = <Widget>[
      TelegramChatsTab(telegram: _telegram, config: _config),
      if (_config.feature('phoosar'))
        PhooSarTab(session: _session, telegram: _telegram)
      else
        const _FeatureOff(title: 'ဖူးစာ'),
      if (_config.feature('news'))
        TelegramNewsTab(telegram: _telegram)
      else
        const _FeatureOff(title: 'News'),
      SettingsTab(
        config: _config,
        telegram: _telegram,
        themeMode: widget.themeMode,
        accentId: widget.accentId,
        onThemeMode: widget.onThemeMode,
        onAccent: widget.onAccent,
        onCheckUpdate: _checkUpdate,
      ),
      ProfileTab(session: _session, telegram: _telegram),
    ];

    return Scaffold(
      body: Stack(
        children: [
          IndexedStack(index: _tab, children: pages),
          Positioned(
            left: 14,
            right: 14,
            bottom: 10 + MediaQuery.of(context).padding.bottom,
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 480),
                child: _bottomNav(context),
              ),
            ),
          ),
          if (_tab == 0 || _tab == 2)
            ListenableBuilder(
              listenable: _telegram,
              builder: (context, _) => _telegram.isReady
                  ? Positioned(
                      right: 16,
                      bottom: 88 + MediaQuery.of(context).padding.bottom,
                      child: Material(
                        color: Theme.of(context).colorScheme.primary,
                        shape: const CircleBorder(),
                        elevation: 6,
                        child: IconButton(
                          iconSize: 24,
                          padding: const EdgeInsets.all(17),
                          icon: Icon(
                            Icons.add,
                            color: Theme.of(context).colorScheme.onPrimary,
                          ),
                          tooltip: 'အသစ် ဖန်တီးမယ်',
                          onPressed: () =>
                              showCreateMenuSheet(context, _telegram),
                        ),
                      ),
                    )
                  : const SizedBox.shrink(),
            ),
        ],
      ),
    );
  }

  // Floating pill bottom nav, mirroring webapp .bottom-nav: glass-strong,
  // blur 24, radius 999, padding 5, sliding accent-soft indicator,
  // thin stroke icons, unread badge on Chat tab.
  Widget _bottomNav(BuildContext context) {
    final theme = Theme.of(context);
    final dark = theme.brightness == Brightness.dark;
    return ClipRRect(
      borderRadius: BorderRadius.circular(999),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 24, sigmaY: 24),
        child: Container(
          padding: const EdgeInsets.all(5),
          decoration: BoxDecoration(
            color: (dark ? const Color(0xFF242426) : Colors.white).withValues(
              alpha: 0.88,
            ),
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: theme.colorScheme.outline),
            boxShadow: const [
              BoxShadow(
                color: Color(0x29000000),
                blurRadius: 36,
                offset: Offset(0, 14),
              ),
              BoxShadow(
                color: Color(0x14000000),
                blurRadius: 10,
                offset: Offset(0, 3),
              ),
            ],
          ),
          child: LayoutBuilder(
            builder: (context, constraints) {
              final tabWidth = constraints.maxWidth / _tabs.length;
              return Stack(
                children: [
                  AnimatedPositioned(
                    duration: const Duration(milliseconds: 320),
                    curve: Curves.easeOutCubic,
                    left: tabWidth * _tab,
                    top: 0,
                    bottom: 0,
                    width: tabWidth,
                    child: Container(
                      decoration: BoxDecoration(
                        color: theme.colorScheme.primary.withValues(
                          alpha: 0.15,
                        ),
                        borderRadius: BorderRadius.circular(999),
                      ),
                    ),
                  ),
                  Row(
                    children: [
                      for (var i = 0; i < _tabs.length; i++)
                        Expanded(
                          child: InkWell(
                            borderRadius: BorderRadius.circular(999),
                            onTap: () => setState(() => _tab = i),
                            child: Container(
                              constraints: const BoxConstraints(minHeight: 54),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 2,
                                vertical: 6,
                              ),
                              child: Column(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Stack(
                                    clipBehavior: Clip.none,
                                    children: [
                                      Icon(
                                        _tabs[i].$1,
                                        size: 23,
                                        color: _tab == i
                                            ? theme.colorScheme.primary
                                            : theme
                                                  .colorScheme
                                                  .onSurfaceVariant,
                                      ),
                                      if (i == 0)
                                        ListenableBuilder(
                                          listenable: _telegram,
                                          builder: (context, _) {
                                            final unread = _telegram.chats
                                                .fold<int>(
                                                  0,
                                                  (sum, c) =>
                                                      sum + c.unreadCount,
                                                );
                                            if (unread == 0) {
                                              return const SizedBox.shrink();
                                            }
                                            return Positioned(
                                              top: -6,
                                              right: -10,
                                              child: Container(
                                                constraints:
                                                    const BoxConstraints(
                                                      minWidth: 19,
                                                    ),
                                                height: 19,
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                      horizontal: 5,
                                                    ),
                                                decoration: BoxDecoration(
                                                  color:
                                                      theme.colorScheme.primary,
                                                  borderRadius:
                                                      BorderRadius.circular(
                                                        999,
                                                      ),
                                                ),
                                                alignment: Alignment.center,
                                                child: Text(
                                                  unread > 99
                                                      ? '99+'
                                                      : '$unread',
                                                  style: TextStyle(
                                                    fontSize: 11,
                                                    fontWeight: FontWeight.w700,
                                                    height: 1.2,
                                                    color: theme
                                                        .colorScheme
                                                        .onPrimary,
                                                  ),
                                                ),
                                              ),
                                            );
                                          },
                                        ),
                                    ],
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    _tabs[i].$2,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      fontSize: 11.5,
                                      height: 1.45,
                                      fontWeight: FontWeight.w600,
                                      color: _tab == i
                                          ? theme.colorScheme.primary
                                          : theme.colorScheme.onSurfaceVariant,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }

  Widget _lockScreen(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      body: SafeArea(
        child: Column(
          children: [
            const Spacer(),
            const Icon(Icons.lock_outline, size: 44),
            const SizedBox(height: 14),
            Text('Passcode ရိုက်ပါ', style: theme.textTheme.titleMedium),
            const SizedBox(height: 10),
            OutlinedButton.icon(
              onPressed: () async {
                try {
                  final ok = await NativeMedia.biometricAuth();
                  if (ok && mounted) setState(() => _unlocked = true);
                } catch (_) {
                  // Biometric unavailable: PIN still works.
                }
              },
              icon: const Icon(Icons.fingerprint, size: 20),
              label: const Text('လက်ဗွေနဲ့ ဖွင့်မယ်'),
            ),
            const SizedBox(height: 18),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                for (var i = 0; i < 4; i++)
                  Container(
                    width: 14,
                    height: 14,
                    margin: const EdgeInsets.symmetric(horizontal: 8),
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: i < _pinEntry.length
                          ? theme.colorScheme.primary
                          : theme.colorScheme.surfaceContainerHighest,
                      border: Border.all(color: theme.colorScheme.outline),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 12),
            SizedBox(
              height: 24,
              child: _pinWrong
                  ? const Text(
                      'မှားနေတယ်',
                      style: TextStyle(color: XColors.danger),
                    )
                  : null,
            ),
            const Spacer(),
            Padding(
              padding: const EdgeInsets.fromLTRB(48, 0, 48, 28),
              child: GridView.count(
                crossAxisCount: 3,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                childAspectRatio: 1.6,
                children: [
                  for (final d in [
                    '1',
                    '2',
                    '3',
                    '4',
                    '5',
                    '6',
                    '7',
                    '8',
                    '9',
                    '',
                    '0',
                    '⌫',
                  ])
                    d.isEmpty
                        ? const SizedBox.shrink()
                        : InkWell(
                            customBorder: const CircleBorder(),
                            onTap: () {
                              if (d == '⌫') {
                                setState(() {
                                  if (_pinEntry.isNotEmpty) {
                                    _pinEntry = _pinEntry.substring(
                                      0,
                                      _pinEntry.length - 1,
                                    );
                                  }
                                });
                              } else {
                                _pinDigit(d);
                              }
                            },
                            child: Center(
                              child: d == '⌫'
                                  ? const Icon(
                                      Icons.backspace_outlined,
                                      size: 24,
                                    )
                                  : Text(
                                      d,
                                      style: const TextStyle(
                                        fontSize: 26,
                                        fontWeight: FontWeight.w500,
                                      ),
                                    ),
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

  Widget _maintenanceScreen(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                Icons.build_outlined,
                size: 52,
                color: theme.colorScheme.onSurfaceVariant,
              ),
              const SizedBox(height: 14),
              Text('ခဏ ပြင်ဆင်နေပါတယ်', style: theme.textTheme.titleMedium),
              const SizedBox(height: 6),
              Text(
                _config.maintenanceMessage.isNotEmpty
                    ? _config.maintenanceMessage
                    : 'ခဏနေရင် ပြန်လာကြည့်ပါ။',
                textAlign: TextAlign.center,
                style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: _loadConfig,
                child: const Text('ထပ်စမ်းမယ်'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _FeatureOff extends StatelessWidget {
  final String title;
  const _FeatureOff({required this.title});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(
      children: [
        FrostedHeader(title: title),
        Expanded(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(32, 24, 32, 96),
              child: Text(
                'ဒီ feature ကို ခဏ ပိတ်ထားပါတယ်။ နောက်မှ ပြန်ဖွင့်ပေးပါမယ်။',
                textAlign: TextAlign.center,
                style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
