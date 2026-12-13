import 'package:flutter/material.dart';

/// Neutral iOS-style palette mirroring the X Chat webapp
/// (graphite accent default, no saturated browser blue).
class XColors {
  static const bgLight = Color(0xFFF2F2F7);
  static const surfaceLight = Color(0xFFFFFFFF);
  static const textLight = Color(0xFF1C1C1E);
  static const mutedLight = Color(0xFF59595F);
  static const borderLight = Color(0x1A3C3C43);
  static const bgDark = Color(0xFF000000);
  static const surfaceDark = Color(0xFF1C1C1E);
  static const surfaceDark2 = Color(0xFF2C2C2E);
  static const textDark = Color(0xFFFFFFFF);
  static const mutedDark = Color(0xFFAEAEB2);
  static const borderDark = Color(0x33EBEBF5);
  static const danger = Color(0xFFD64541);
  static const heart = Color(0xFFE0245E);
}

class AccentOption {
  final String id;
  final String label;
  final Color light;
  final Color dark;
  const AccentOption(this.id, this.label, this.light, this.dark);
}

const accentOptions = <AccentOption>[
  AccentOption('graphite', 'ဂရပ်ဖိုက်', Color(0xFF4A4A4F), Color(0xFFA7A7AD)),
  AccentOption('slate', 'ဆလိတ်', Color(0xFF2F6FB4), Color(0xFF7AA7CF)),
  AccentOption('sage', 'ဆေ့ဂျ်', Color(0xFF5C7355), Color(0xFF93AD88)),
  AccentOption('clay', 'ရွှံ့စေးရောင်', Color(0xFF96604A), Color(0xFFC08A6D)),
  AccentOption('plum', 'ဇီးရောင်', Color(0xFF71586C), Color(0xFFB59AAC)),
  AccentOption('teal', 'တီးလ်', Color(0xFF43706C), Color(0xFF7FB3AE)),
];

AccentOption accentById(String id) => accentOptions.firstWhere(
  (a) => a.id == id,
  orElse: () => accentOptions.first,
);

ThemeData xTheme(Brightness brightness, AccentOption accent) {
  final dark = brightness == Brightness.dark;
  final accentColor = dark ? accent.dark : accent.light;
  final scheme = ColorScheme(
    brightness: brightness,
    primary: accentColor,
    onPrimary: dark ? Colors.black : Colors.white,
    secondary: accentColor,
    onSecondary: dark ? Colors.black : Colors.white,
    error: XColors.danger,
    onError: Colors.white,
    surface: dark ? XColors.surfaceDark : XColors.surfaceLight,
    onSurface: dark ? XColors.textDark : XColors.textLight,
    surfaceContainerHighest: dark
        ? XColors.surfaceDark2
        : const Color(0xFFE9E9EE),
    onSurfaceVariant: dark ? XColors.mutedDark : XColors.mutedLight,
    outline: dark ? XColors.borderDark : XColors.borderLight,
    outlineVariant: dark ? XColors.borderDark : XColors.borderLight,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: dark ? XColors.bgDark : XColors.bgLight,
    fontFamilyFallback: const [
      'Noto Sans Myanmar',
      'Myanmar Text',
      'Pyidaungsu',
    ],
    textTheme: const TextTheme(
      bodyLarge: TextStyle(fontSize: 16, height: 1.55),
      bodyMedium: TextStyle(fontSize: 14.5, height: 1.55),
      bodySmall: TextStyle(fontSize: 12.5, height: 1.5),
      titleLarge: TextStyle(
        fontSize: 22,
        fontWeight: FontWeight.w700,
        height: 1.4,
      ),
      titleMedium: TextStyle(
        fontSize: 16.5,
        fontWeight: FontWeight.w600,
        height: 1.45,
      ),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: (dark ? XColors.bgDark : XColors.bgLight).withValues(
        alpha: 0.82,
      ),
      foregroundColor: dark ? XColors.textDark : XColors.textLight,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(
        fontSize: 20,
        fontWeight: FontWeight.w700,
        height: 1.4,
        color: dark ? XColors.textDark : XColors.textLight,
      ),
    ),
    cardTheme: CardThemeData(
      color: dark ? XColors.surfaceDark : XColors.surfaceLight,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: scheme.outline),
      ),
      margin: EdgeInsets.zero,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(0, 48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        textStyle: const TextStyle(
          fontSize: 15.5,
          fontWeight: FontWeight.w600,
          height: 1.4,
        ),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: dark ? XColors.surfaceDark2 : const Color(0xFFE9E9EE),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide.none,
      ),
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
    ),
    dividerTheme: DividerThemeData(
      color: scheme.outline,
      thickness: 0.6,
      space: 0.6,
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
    ),
  );
}

/// Frosted-glass header strip used at the top of each tab.
class FrostedHeader extends StatelessWidget {
  final String title;
  final List<Widget> actions;
  final Widget? bottom;
  final Widget? leading;
  const FrostedHeader({
    super.key,
    required this.title,
    this.actions = const [],
    this.bottom,
    this.leading,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Container(
      decoration: BoxDecoration(
        color: theme.scaffoldBackgroundColor.withValues(alpha: 0.85),
        border: Border(bottom: BorderSide(color: theme.colorScheme.outline)),
      ),
      child: SafeArea(
        bottom: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SizedBox(
              height: 56,
              child: Row(
                children: [
                  if (leading != null) leading! else const SizedBox(width: 16),
                  Expanded(
                    child: Text(title, style: theme.appBarTheme.titleTextStyle),
                  ),
                  ...actions,
                  const SizedBox(width: 8),
                ],
              ),
            ),
            if (bottom != null) bottom!,
          ],
        ),
      ),
    );
  }
}

class AvatarCircle extends StatelessWidget {
  final String name;
  final String? photoUrl;
  final double size;
  const AvatarCircle({
    super.key,
    required this.name,
    this.photoUrl,
    this.size = 48,
  });

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final initial = name.trim().isEmpty ? '?' : name.trim().characters.first;
    return ClipOval(
      child: Container(
        width: size,
        height: size,
        color: scheme.surfaceContainerHighest,
        alignment: Alignment.center,
        child: (photoUrl != null && photoUrl!.isNotEmpty)
            ? Image.network(
                photoUrl!,
                width: size,
                height: size,
                fit: BoxFit.cover,
                errorBuilder: (_, __, ___) => Text(
                  initial,
                  style: TextStyle(
                    fontSize: size * 0.4,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              )
            : Text(
                initial,
                style: TextStyle(
                  fontSize: size * 0.4,
                  fontWeight: FontWeight.w600,
                ),
              ),
      ),
    );
  }
}
