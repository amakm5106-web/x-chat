import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api.dart';
import 'media.dart';
import 'store.dart';
import 'telegram.dart';
import 'theme.dart';

const regions = [
  'ရန်ကုန်',
  'မန္တလေး',
  'နေပြည်တော်',
  'စစ်ကိုင်း',
  'မကွေး',
  'ပဲခူး',
  'ဧရာဝတီ',
  'တနင်္သာရီ',
  'ကချင်',
  'ကယား',
  'ကရင်',
  'ချင်း',
  'မွန်',
  'ရခိုင်',
  'ရှမ်း',
];
const ageRanges = [
  '19 - 22 နှစ်',
  '23 - 26 နှစ်',
  '27 - 30 နှစ်',
  '31 နှစ်အထက်',
];

void showError(BuildContext context, Object e) {
  if (!context.mounted) return;
  ScaffoldMessenger.of(
    context,
  ).showSnackBar(SnackBar(content: Text(e is ApiException ? e.message : '$e')));
}

/// Shared PhooSar session state, so the Profile tab and the ဖူးစာ tab
/// always show the same account.
class PhooSarSession extends ChangeNotifier {
  MeProfile? me;
  bool loading = false;
  String? error;

  bool get signedIn => Store.token != null;

  Future<void> refresh() async {
    if (!signedIn) {
      me = null;
      notifyListeners();
      return;
    }
    loading = true;
    notifyListeners();
    try {
      me = await PhooSarApi.me();
      error = null;
    } on ApiException catch (e) {
      if (e.status == 401) {
        await Store.setToken(null);
        me = null;
      }
      error = e.message;
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> signOut() async {
    await Store.setToken(null);
    me = null;
    notifyListeners();
  }

  void setMe(MeProfile? value) {
    me = value;
    notifyListeners();
  }
}

// ---------------------------------------------------------------------------
// ဖူးစာ tab
// ---------------------------------------------------------------------------
class PhooSarTab extends StatefulWidget {
  final PhooSarSession session;
  final TelegramService telegram;
  const PhooSarTab({super.key, required this.session, required this.telegram});

  @override
  State<PhooSarTab> createState() => _PhooSarTabState();
}

class _PhooSarTabState extends State<PhooSarTab> {
  Bootstrap? _data;
  List<CardProfile> _cards = [];
  bool _loading = true;
  String? _error;
  bool _swiping = false;
  int _segment = 0; // 0 discover, 1 matches, 2 anonymous chat

  @override
  void initState() {
    super.initState();
    widget.session.addListener(_onSession);
    _load();
  }

  @override
  void dispose() {
    widget.session.removeListener(_onSession);
    super.dispose();
  }

  void _onSession() {
    if (mounted) _load();
  }

  Future<void> _load() async {
    if (!widget.session.signedIn) {
      setState(() {
        _loading = false;
        _data = null;
        _cards = [];
      });
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await PhooSarApi.bootstrap();
      if (!mounted) return;
      widget.session.setMe(data.me);
      setState(() {
        _data = data;
        _cards = List.of(data.discover);
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      if (e.status == 401) await widget.session.signOut();
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  Future<void> _swipe(String action) async {
    if (_swiping || _cards.isEmpty) return;
    final card = _cards.first;
    setState(() {
      _swiping = true;
      _cards = _cards.sublist(1);
    });
    try {
      final partner = await PhooSarApi.swipe(card.id, action);
      if (!mounted) return;
      if (partner != null) {
        await _showMatch(partner);
        _load();
      }
      if (_cards.length < 5) {
        final more = await PhooSarApi.discover();
        if (mounted) {
          final seen = _cards.map((c) => c.id).toSet();
          setState(
            () => _cards = [
              ..._cards,
              ...more.where((c) => !seen.contains(c.id)),
            ],
          );
        }
      }
    } catch (e) {
      if (mounted) {
        setState(() => _cards = [card, ..._cards]);
        showError(context, e);
      }
    } finally {
      if (mounted) setState(() => _swiping = false);
    }
  }

  Future<void> _showMatch(CardProfile partner) {
    return showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        icon: const Icon(Icons.favorite, color: XColors.heart, size: 40),
        title: const Text('ဖူးစာ ဆုံပြီ!', textAlign: TextAlign.center),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            AvatarCircle(
              name: partner.displayName,
              photoUrl: partner.photoUrl,
              size: 84,
            ),
            const SizedBox(height: 12),
            Text(
              partner.displayName,
              style: Theme.of(ctx).textTheme.titleMedium,
              textAlign: TextAlign.center,
            ),
            if (partner.username.isNotEmpty)
              Text(
                '@${partner.username}',
                style: TextStyle(
                  color: Theme.of(ctx).colorScheme.onSurfaceVariant,
                ),
              ),
            const SizedBox(height: 8),
            const Text(
              'နှစ်ယောက်စလုံး Like လုပ်ထားပါတယ်။ Telegram မှာ စကားပြောနိုင်ပါပြီ။',
              textAlign: TextAlign.center,
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('နောက်မှ'),
          ),
          FilledButton(
            onPressed: () async {
              Navigator.pop(ctx);
              final uri = Uri.tryParse(partner.tgLink);
              if (uri != null)
                await launchUrl(uri, mode: LaunchMode.externalApplication);
            },
            child: const Text('Telegram မှာ ပြောမယ်'),
          ),
        ],
      ),
    );
  }

  Future<void> _cardMenu(CardProfile card) async {
    final choice = await showModalBottomSheet<String>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.block, size: 21),
              title: const Text('Block လုပ်မယ်'),
              onTap: () => Navigator.pop(ctx, 'block'),
            ),
            ListTile(
              leading: const Icon(Icons.flag_outlined, size: 21),
              title: const Text('Report လုပ်မယ်'),
              onTap: () => Navigator.pop(ctx, 'report'),
            ),
          ],
        ),
      ),
    );
    if (choice == null || !mounted) return;
    try {
      if (choice == 'block') {
        await PhooSarApi.block(card.id);
      } else {
        await PhooSarApi.report(card.id, 'inappropriate');
      }
      if (mounted)
        setState(() => _cards = _cards.where((c) => c.id != card.id).toList());
    } catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = widget.session;
    return Column(
      children: [
        FrostedHeader(
          title: 'ဖူးစာ',
          actions: [
            if ((_data?.likesIncoming ?? 0) > 0)
              Padding(
                padding: const EdgeInsets.only(right: 4),
                child: Chip(
                  avatar: const Icon(
                    Icons.favorite,
                    size: 16,
                    color: XColors.heart,
                  ),
                  label: Text('${_data!.likesIncoming}'),
                  visualDensity: VisualDensity.compact,
                ),
              ),
            IconButton(
              icon: const Icon(Icons.refresh, size: 22),
              tooltip: 'ပြန်တင်မယ်',
              onPressed: session.signedIn ? _load : null,
            ),
          ],
          bottom: session.signedIn
              ? Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
                  child: SegmentedButton<int>(
                    // Labels/icons mirror webapp phoo-segments (discover /
                    // matches / anon). Webapp also has Like များ + Profile
                    // segments; here likes are a count badge (API has no
                    // likes list yet) and Profile is its own bottom tab.
                    segments: const [
                      ButtonSegment(
                        value: 0,
                        icon: Icon(Icons.search, size: 17),
                        label: Text('ရှာမယ်'),
                      ),
                      ButtonSegment(
                        value: 1,
                        icon: Icon(Icons.favorite_border, size: 17),
                        label: Text('Match များ'),
                      ),
                      ButtonSegment(
                        value: 2,
                        icon: Icon(Icons.visibility_off_outlined, size: 17),
                        label: Text('Anonymous'),
                      ),
                    ],
                    selected: {_segment},
                    onSelectionChanged: (s) =>
                        setState(() => _segment = s.first),
                    showSelectedIcon: false,
                  ),
                )
              : null,
        ),
        Expanded(child: _body()),
      ],
    );
  }

  Widget _body() {
    if (!widget.session.signedIn) {
      return PhooSarLogin(onSignedIn: _load, telegram: widget.telegram);
    }
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) {
      return _EmptyState(
        icon: Icons.cloud_off_outlined,
        title: _error!,
        actionLabel: 'ထပ်စမ်းမယ်',
        onAction: _load,
      );
    }
    final me = _data?.me;
    if (me != null && (!me.profileComplete || me.deleted)) {
      return ProfileForm(profile: me, onSaved: (_) => _load());
    }
    switch (_segment) {
      case 1:
        return _matches();
      case 2:
        return AnonChat(initialStatus: _data?.queueStatus ?? 'idle');
      default:
        return _discover();
    }
  }

  Widget _discover() {
    if (_cards.isEmpty) {
      return _EmptyState(
        icon: Icons.favorite_border,
        title: 'ပြစရာ profile မရှိသေးပါ',
        subtitle: 'နောက်မှ ပြန်လာကြည့်ပါ၊ profile အသစ်တွေ ထပ်တက်လာပါမယ်။',
        actionLabel: 'ပြန်တင်မယ်',
        onAction: _load,
      );
    }
    final card = _cards.first;
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 96),
      child: Column(
        children: [
          Expanded(
            child: Card(
              clipBehavior: Clip.antiAlias,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Expanded(
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        if (card.photoUrl != null && card.photoUrl!.isNotEmpty)
                          Image.network(
                            card.photoUrl!,
                            fit: BoxFit.cover,
                            errorBuilder: (_, __, ___) => _photoFallback(card),
                          )
                        else
                          _photoFallback(card),
                        Positioned(
                          top: 8,
                          right: 8,
                          child: IconButton.filledTonal(
                            icon: const Icon(Icons.more_horiz, size: 20),
                            tooltip: 'နောက်ထပ်',
                            onPressed: () => _cardMenu(card),
                          ),
                        ),
                        if (card.vip)
                          const Positioned(
                            top: 14,
                            left: 14,
                            child: Chip(
                              label: Text('VIP'),
                              visualDensity: VisualDensity.compact,
                            ),
                          ),
                      ],
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          card.displayName,
                          style: theme.textTheme.titleLarge,
                        ),
                        if ([
                          card.ageRange,
                          card.region,
                        ].where((s) => s.isNotEmpty).isNotEmpty)
                          Text(
                            [
                              card.ageRange,
                              card.region,
                            ].where((s) => s.isNotEmpty).join(' · '),
                            style: TextStyle(
                              color: theme.colorScheme.onSurfaceVariant,
                            ),
                          ),
                        if (card.bio.isNotEmpty) ...[
                          const SizedBox(height: 6),
                          Text(
                            card.bio,
                            maxLines: 4,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              SizedBox(
                width: 64,
                height: 64,
                child: OutlinedButton(
                  onPressed: _swiping ? null : () => _swipe('skip'),
                  style: OutlinedButton.styleFrom(
                    shape: const CircleBorder(),
                    padding: EdgeInsets.zero,
                  ),
                  child: const Icon(Icons.close, size: 28),
                ),
              ),
              const SizedBox(width: 28),
              SizedBox(
                width: 72,
                height: 72,
                child: FilledButton(
                  onPressed: _swiping ? null : () => _swipe('like'),
                  style: FilledButton.styleFrom(
                    shape: const CircleBorder(),
                    padding: EdgeInsets.zero,
                    backgroundColor: XColors.heart,
                    foregroundColor: Colors.white,
                  ),
                  child: const Icon(Icons.favorite, size: 32),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _photoFallback(CardProfile card) {
    final scheme = Theme.of(context).colorScheme;
    return Container(
      color: scheme.surfaceContainerHighest,
      alignment: Alignment.center,
      child: AvatarCircle(name: card.displayName, size: 120),
    );
  }

  Widget _matches() {
    final matches = _data?.matches ?? [];
    if (matches.isEmpty) {
      return const _EmptyState(
        icon: Icons.people_outline,
        title: 'ဆုံထားသူ မရှိသေးပါ',
        subtitle: 'နှစ်ယောက်စလုံး Like လုပ်မိရင် ဒီမှာ ပေါ်လာပါမယ်။',
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 96),
      itemCount: matches.length,
      separatorBuilder: (_, __) => const SizedBox(height: 10),
      itemBuilder: (ctx, i) {
        final partner = matches[i].partner;
        return Card(
          child: ListTile(
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 14,
              vertical: 6,
            ),
            leading: AvatarCircle(
              name: partner.displayName,
              photoUrl: partner.photoUrl,
              size: 52,
            ),
            title: Text(partner.displayName),
            subtitle: Text(
              partner.username.isNotEmpty
                  ? '@${partner.username}'
                  : [
                      partner.ageRange,
                      partner.region,
                    ].where((s) => s.isNotEmpty).join(' · '),
            ),
            trailing: const Icon(Icons.open_in_new, size: 20),
            onTap: () async {
              final uri = Uri.tryParse(partner.tgLink);
              if (uri != null)
                await launchUrl(uri, mode: LaunchMode.externalApplication);
            },
          ),
        );
      },
    );
  }
}

class _EmptyState extends StatelessWidget {
  final IconData icon;
  final String title;
  final String? subtitle;
  final String? actionLabel;
  final VoidCallback? onAction;
  const _EmptyState({
    required this.icon,
    required this.title,
    this.subtitle,
    this.actionLabel,
    this.onAction,
  });

  @override
  Widget build(BuildContext context) {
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
            if (subtitle != null) ...[
              const SizedBox(height: 6),
              Text(
                subtitle!,
                textAlign: TextAlign.center,
                style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
              ),
            ],
            if (actionLabel != null) ...[
              const SizedBox(height: 16),
              FilledButton(onPressed: onAction, child: Text(actionLabel!)),
            ],
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Login via bot deep link (real server confirmation, never faked)
// ---------------------------------------------------------------------------
class PhooSarLogin extends StatefulWidget {
  final VoidCallback onSignedIn;
  final TelegramService telegram;
  const PhooSarLogin({
    super.key,
    required this.onSignedIn,
    required this.telegram,
  });

  @override
  State<PhooSarLogin> createState() => _PhooSarLoginState();
}

class _PhooSarLoginState extends State<PhooSarLogin> {
  bool _busy = false;
  bool _waiting = false;
  bool _cancelled = false;

  @override
  void initState() {
    super.initState();
    // Like the webapp: opening the tab auto-auths inside the app.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && widget.telegram.isReady) _start();
    });
  }

  @override
  void dispose() {
    _cancelled = true;
    super.dispose();
  }

  Future<void> _start() async {
    setState(() {
      _busy = true;
      _cancelled = false;
    });
    try {
      if (!widget.telegram.isReady) {
        throw ApiException(
          'အရင်ဆုံး Chat tab မှာ Telegram အကောင့် ဝင်ထားပါ',
          401,
        );
      }
      final start = await PhooSarApi.authStart();
      // In-app auth (webapp parity): send /start auth_<code> to the bot
      // via TDLib inside this app — never open official Telegram.
      final bot = await widget.telegram.searchPublicChat('Xpatanarbot');
      if (bot == null) {
        throw ApiException('Bot ကို ရှာမတွေ့ပါ၊ ထပ်စမ်းကြည့်ပါ', 404);
      }
      await widget.telegram.sendText(bot.id, '/start auth_${start.code}');
      try {
        await widget.telegram.setChatArchived(bot.id, true);
      } catch (_) {}
      if (!mounted) return;
      setState(() => _waiting = true);
      // Long-poll until the bot confirms (code lives 10 minutes).
      final deadline = DateTime.now().add(const Duration(minutes: 10));
      while (!_cancelled && DateTime.now().isBefore(deadline)) {
        final token = await PhooSarApi.authPoll(start.code);
        if (token != null) {
          await Store.setToken(token);
          if (mounted) widget.onSignedIn();
          return;
        }
      }
      if (mounted && !_cancelled) {
        showError(
          context,
          ApiException('အချိန်ကုန်သွားပြီ၊ ထပ်စမ်းကြည့်ပါ', 410),
        );
      }
    } catch (e) {
      if (mounted && !_cancelled) showError(context, e);
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _waiting = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(32, 24, 32, 96),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.favorite_border, size: 56, color: XColors.heart),
            const SizedBox(height: 16),
            Text('ဖူးစာ', style: theme.textTheme.titleLarge),
            const SizedBox(height: 8),
            Text(
              'ဒီ app ထဲမှာပဲ အလိုအလျောက် ဝင်ပေးပါမယ်။\nအခြား app ဖွင့်စရာ မလိုပါ။',
              textAlign: TextAlign.center,
              style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
            ),
            const SizedBox(height: 20),
            if (_waiting) ...[
              const CircularProgressIndicator(),
              const SizedBox(height: 12),
              const Text('ဝင်နေတယ်…'),
              const SizedBox(height: 8),
              TextButton(
                onPressed: () => setState(() => _cancelled = true),
                child: const Text('ရပ်မယ်'),
              ),
            ] else
              FilledButton.icon(
                onPressed: _busy ? null : _start,
                icon: const Icon(Icons.send_outlined, size: 20),
                label: Text(_busy ? 'ခဏစောင့်ပါ…' : 'ဝင်မယ်'),
              ),
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Own profile form (create / edit)
// ---------------------------------------------------------------------------
class ProfileForm extends StatefulWidget {
  final MeProfile profile;
  final void Function(MeProfile) onSaved;
  const ProfileForm({super.key, required this.profile, required this.onSaved});

  @override
  State<ProfileForm> createState() => _ProfileFormState();
}

class _ProfileFormState extends State<ProfileForm> {
  late final TextEditingController _nickname;
  late final TextEditingController _bio;
  String _gender = '';
  String _ageRange = '';
  String _region = '';
  bool _confirmAge = false;
  bool _busy = false;
  bool _photoBusy = false;
  String? _photoUrl;

  @override
  void initState() {
    super.initState();
    final p = widget.profile;
    _nickname = TextEditingController(
      text: p.deleted ? '' : (p.nickname.isNotEmpty ? p.nickname : p.firstName),
    );
    _bio = TextEditingController(text: p.deleted ? '' : p.bio);
    _gender = p.deleted ? '' : p.gender;
    _ageRange = p.deleted ? '' : p.ageRange;
    _region = p.deleted ? '' : p.region;
    _photoUrl = p.deleted ? null : p.photoUrl;
  }

  Future<void> _uploadPhoto() async {
    if (_photoBusy) return;
    try {
      final picked = await NativeMedia.pickFile(mime: 'image/*');
      if (picked == null) return;
      if (picked.size > 8 * 1024 * 1024) {
        if (mounted) {
          showError(context, ApiException('ပုံ အရမ်းကြီးတယ် (8MB ကျော်)၊ ပိုသေးတဲ့ပုံ ရွေးပါ', 400));
        }
        return;
      }
      setState(() => _photoBusy = true);
      final bytes = await File(picked.path).readAsBytes();
      final mime = picked.mime.startsWith('image/')
          ? picked.mime
          : 'image/jpeg';
      final me = await PhooSarApi.uploadPhoto(mime, base64Encode(bytes));
      if (mounted) {
        setState(() => _photoUrl = me.photoUrl);
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('ပုံ တင်ပြီးပါပြီ')));
      }
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _photoBusy = false);
    }
  }

  Future<void> _deletePhoto() async {
    if (_photoBusy) return;
    setState(() => _photoBusy = true);
    try {
      final me = await PhooSarApi.deletePhoto();
      if (mounted) {
        setState(() => _photoUrl = me.photoUrl);
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('ပုံ ဖျက်ပြီးပါပြီ')));
      }
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _photoBusy = false);
    }
  }

  @override
  void dispose() {
    _nickname.dispose();
    _bio.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_nickname.text.trim().isEmpty ||
        _gender.isEmpty ||
        _ageRange.isEmpty ||
        _region.isEmpty ||
        _bio.text.trim().isEmpty) {
      showError(context, ApiException('အချက်အလက် အကုန် ဖြည့်ပါ', 400));
      return;
    }
    if (!_confirmAge) {
      showError(
        context,
        ApiException('အသက် ၁၈ နှစ် ပြည့်ကြောင်း အတည်ပြုပါ', 400),
      );
      return;
    }
    setState(() => _busy = true);
    try {
      await PhooSarApi.saveProfile({
        'nickname': _nickname.text.trim(),
        'gender': _gender,
        'ageRange': _ageRange,
        'region': _region,
        'bio': _bio.text.trim(),
        'confirmAge': true,
      });
      final me = await PhooSarApi.me();
      if (mounted) widget.onSaved(me);
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 96),
      children: [
        Text('ကိုယ့် profile ဖြည့်ပါ', style: theme.textTheme.titleMedium),
        const SizedBox(height: 4),
        const SizedBox(height: 14),
        Center(
          child: AvatarCircle(
            name: _nickname.text,
            photoUrl: _photoUrl,
            size: 96,
          ),
        ),
        const SizedBox(height: 10),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            FilledButton.tonalIcon(
              onPressed: _photoBusy ? null : _uploadPhoto,
              icon: const Icon(Icons.photo_camera_outlined, size: 18),
              label: Text(_photoBusy ? 'တင်နေတယ်…' : 'ပုံ တင်/ပြောင်းမယ်'),
            ),
            if (_photoUrl != null && _photoUrl!.isNotEmpty) ...[
              const SizedBox(width: 8),
              OutlinedButton(
                onPressed: _photoBusy ? null : _deletePhoto,
                child: const Text('ပုံ ဖျက်မယ်'),
              ),
            ],
          ],
        ),
        const SizedBox(height: 16),
        TextField(
          controller: _nickname,
          maxLength: 64,
          decoration: const InputDecoration(
            labelText: 'နာမည်',
            counterText: '',
          ),
        ),
        const SizedBox(height: 14),
        const Text('ကျား / မ'),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          children: [
            ChoiceChip(
              label: const Text('ကျား'),
              selected: _gender == 'male',
              onSelected: (_) => setState(() => _gender = 'male'),
            ),
            ChoiceChip(
              label: const Text('မ'),
              selected: _gender == 'female',
              onSelected: (_) => setState(() => _gender = 'female'),
            ),
          ],
        ),
        const SizedBox(height: 14),
        const Text('အသက်'),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          children: [
            for (final a in ageRanges)
              ChoiceChip(
                label: Text(a),
                selected: _ageRange == a,
                onSelected: (_) => setState(() => _ageRange = a),
              ),
          ],
        ),
        const SizedBox(height: 14),
        DropdownButtonFormField<String>(
          initialValue: _region.isEmpty ? null : _region,
          decoration: const InputDecoration(labelText: 'ဒေသ'),
          items: [
            for (final r in regions) DropdownMenuItem(value: r, child: Text(r)),
          ],
          onChanged: (v) => setState(() => _region = v ?? ''),
        ),
        const SizedBox(height: 14),
        TextField(
          controller: _bio,
          maxLength: 500,
          maxLines: 3,
          decoration: const InputDecoration(
            labelText: 'ကိုယ့်အကြောင်း',
            hintText: 'ကိုယ့်အကြောင်း တိုတို ရေးပါ',
          ),
        ),
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          controlAffinity: ListTileControlAffinity.leading,
          title: const Text('အသက် ၁၈ နှစ် ပြည့်ပြီးပါပြီ'),
          value: _confirmAge,
          onChanged: (v) => setState(() => _confirmAge = v ?? false),
        ),
        const SizedBox(height: 8),
        FilledButton(
          onPressed: _busy ? null : _save,
          child: Text(_busy ? 'သိမ်းနေတယ်…' : 'သိမ်းမယ်'),
        ),
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// Anonymous queue chat
// ---------------------------------------------------------------------------
class AnonChat extends StatefulWidget {
  final String initialStatus;
  const AnonChat({super.key, required this.initialStatus});

  @override
  State<AnonChat> createState() => _AnonChatState();
}

class _AnonChatState extends State<AnonChat> {
  String _status = 'idle'; // idle | waiting | matched
  final List<ChatMessage> _messages = [];
  final TextEditingController _draft = TextEditingController();
  final ScrollController _scroll = ScrollController();
  double _cursor = 0;
  bool _busy = false;
  bool _alive = true;

  @override
  void initState() {
    super.initState();
    _status = widget.initialStatus;
    if (_status == 'matched') _pollMessages();
    if (_status == 'waiting') _pollQueue();
  }

  @override
  void dispose() {
    _alive = false;
    _draft.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _join() async {
    setState(() => _busy = true);
    try {
      final status = await PhooSarApi.queueJoin();
      if (!mounted) return;
      setState(() {
        _status = status;
        _messages.clear();
        _cursor = 0;
      });
      if (status == 'matched') {
        _pollMessages();
      } else {
        _pollQueue();
      }
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pollQueue() async {
    while (_alive && _status == 'waiting') {
      try {
        final status = await PhooSarApi.queueStatus(wait: true);
        if (!_alive) return;
        if (status != 'waiting') {
          setState(() => _status = status);
          if (status == 'matched') _pollMessages();
          return;
        }
      } catch (_) {
        await Future<void>.delayed(const Duration(seconds: 3));
      }
    }
  }

  Future<void> _pollMessages() async {
    while (_alive && _status == 'matched') {
      try {
        final fresh = await PhooSarApi.chatMessages(
          _cursor,
          wait: _messages.isNotEmpty,
        );
        if (!_alive) return;
        if (fresh.isNotEmpty) {
          setState(() {
            final ids = _messages.map((m) => m.id).toSet();
            _messages.addAll(fresh.where((m) => !ids.contains(m.id)));
            _cursor = fresh
                .map((m) => m.createdAt)
                .fold(_cursor, (a, b) => b > a ? b : a);
          });
          _scrollToBottom();
        }
      } catch (e) {
        if (e is ApiException && (e.status == 404 || e.status == 409)) {
          if (mounted) setState(() => _status = 'idle');
          return;
        }
        await Future<void>.delayed(const Duration(seconds: 3));
      }
    }
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) {
        _scroll.animateTo(
          _scroll.position.maxScrollExtent,
          duration: const Duration(milliseconds: 250),
          curve: Curves.easeOut,
        );
      }
    });
  }

  Future<void> _send() async {
    final text = _draft.text.trim();
    if (text.isEmpty || _busy) return;
    setState(() => _busy = true);
    try {
      final msg = await PhooSarApi.chatSend(text);
      if (!mounted) return;
      _draft.clear();
      setState(() {
        if (!_messages.any((m) => m.id == msg.id)) _messages.add(msg);
        if (msg.createdAt > _cursor) _cursor = msg.createdAt;
      });
      _scrollToBottom();
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _leave() async {
    try {
      if (_status == 'matched') {
        await PhooSarApi.chatEnd();
      } else {
        await PhooSarApi.queueLeave();
      }
    } catch (_) {
      // Leaving locally regardless; server session expires on its own.
    }
    if (mounted) {
      setState(() {
        _status = 'idle';
        _messages.clear();
        _cursor = 0;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    if (_status == 'idle') {
      return _EmptyState(
        icon: Icons.chat_bubble_outline,
        title: 'အမည်မသိ တစ်ယောက်နဲ့ စကားပြောမယ်',
        subtitle: 'ပုံ၊ နာမည်၊ အသက်၊ မြို့ ဘာမှ မပေါ်ဘူး။',
        actionLabel: _busy ? 'ခဏစောင့်ပါ…' : 'စပြောမယ်',
        onAction: _busy ? null : _join,
      );
    }
    if (_status == 'waiting') {
      return Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          const CircularProgressIndicator(),
          const SizedBox(height: 16),
          const Text('ပြောမယ့်သူ ရှာနေတယ်…'),
          const SizedBox(height: 12),
          TextButton(onPressed: _leave, child: const Text('ရပ်မယ်')),
          const SizedBox(height: 80),
        ],
      );
    }
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 8, 4),
          child: Row(
            children: [
              const Icon(Icons.visibility_off_outlined, size: 19),
              const SizedBox(width: 8),
              const Expanded(
                child: Text('အမည်မသိ chat — တစ်ဖက်လူကို မသိနိုင်ပါ'),
              ),
              TextButton(onPressed: _leave, child: const Text('အဆုံးသတ်မယ်')),
            ],
          ),
        ),
        Expanded(
          child: ListView.builder(
            controller: _scroll,
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
            itemCount: _messages.length,
            itemBuilder: (ctx, i) {
              final m = _messages[i];
              final scheme = theme.colorScheme;
              return Align(
                alignment: m.mine
                    ? Alignment.centerRight
                    : Alignment.centerLeft,
                child: Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 9,
                  ),
                  constraints: BoxConstraints(
                    maxWidth: MediaQuery.of(ctx).size.width * 0.76,
                  ),
                  decoration: BoxDecoration(
                    color: m.mine
                        ? scheme.primary
                        : scheme.surfaceContainerHighest,
                    borderRadius: BorderRadius.circular(18),
                  ),
                  child: Text(
                    m.text,
                    style: TextStyle(
                      color: m.mine ? scheme.onPrimary : scheme.onSurface,
                    ),
                  ),
                ),
              );
            },
          ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 4, 12, 84),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _draft,
                    minLines: 1,
                    maxLines: 4,
                    textInputAction: TextInputAction.send,
                    onSubmitted: (_) => _send(),
                    decoration: const InputDecoration(hintText: 'စာရေးပါ…'),
                  ),
                ),
                const SizedBox(width: 8),
                IconButton.filled(
                  onPressed: _busy ? null : _send,
                  icon: const Icon(Icons.arrow_upward, size: 21),
                  tooltip: 'ပို့မယ်',
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
