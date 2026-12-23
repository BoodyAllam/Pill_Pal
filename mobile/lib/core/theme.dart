import 'package:material_ui/material_ui.dart';

import 'models.dart';

class AppColors {
  static const navy = Color(0xFF0B1F5E);
  static const primary = Color(0xFF1670F0);
  static const primaryDark = Color(0xFF0B1F5E);
  static const primaryLight = Color(0xFFE6F0FE);
  static const accent = Color(0xFFF59E0B);
  static const danger = Color(0xFFD64545);
  static const success = Color(0xFF2E9E5B);
  static const info = Color(0xFF0EA5C6);
  static const surface = Color(0xFFF5F8FE);
  static const text = Color(0xFF12214A);
  static const muted = Color(0xFF5E6B8A);
  static const border = Color(0xFFDDE5F3);
}

ThemeData buildTheme(bool isAr) {
  final scheme = ColorScheme.fromSeed(
    seedColor: AppColors.primary,
    primary: AppColors.primary,
    secondary: AppColors.accent,
    error: AppColors.danger,
    surface: Colors.white,
  );
  const radius = BorderRadius.all(Radius.circular(14));
  OutlineInputBorder border(Color c, [double w = 1]) => OutlineInputBorder(
        borderRadius: radius,
        borderSide: BorderSide(color: c, width: w),
      );

  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: AppColors.surface,
    fontFamily: isAr ? 'Roboto' : null,
    appBarTheme: const AppBarTheme(
      backgroundColor: Colors.white,
      foregroundColor: AppColors.text,
      elevation: 0,
      scrolledUnderElevation: 1,
      centerTitle: false,
      titleTextStyle: TextStyle(
        color: AppColors.text,
        fontSize: 20,
        fontWeight: FontWeight.w700,
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      border: border(AppColors.border),
      enabledBorder: border(AppColors.border),
      focusedBorder: border(AppColors.primary, 2),
      errorBorder: border(AppColors.danger),
      focusedErrorBorder: border(AppColors.danger, 2),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(52),
        shape: const RoundedRectangleBorder(borderRadius: radius),
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(52),
        shape: const RoundedRectangleBorder(borderRadius: radius),
        side: const BorderSide(color: AppColors.primary),
        foregroundColor: AppColors.primary,
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
      ),
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: radius,
        side: const BorderSide(color: AppColors.border),
      ),
    ),
    chipTheme: ChipThemeData(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      side: const BorderSide(color: AppColors.border),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Colors.white,
      indicatorColor: AppColors.primaryLight,
      labelTextStyle: WidgetStateProperty.all(
        const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
      ),
    ),
    snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
  );
}

/// Colour per listing status (used by chips).
Color listingStatusColor(ListingStatus s) {
  switch (s) {
    case ListingStatus.approved:
    case ListingStatus.completed:
      return AppColors.success;
    case ListingStatus.pendingReview:
    case ListingStatus.draft:
      return AppColors.accent;
    case ListingStatus.infoRequested:
      return AppColors.info;
    case ListingStatus.reserved:
    case ListingStatus.receivedByPartner:
      return AppColors.primaryDark;
    case ListingStatus.rejected:
    case ListingStatus.expired:
    case ListingStatus.unpublished:
      return AppColors.danger;
    case ListingStatus.withdrawn:
      return AppColors.muted;
  }
}

Color requestStatusColor(RequestStatus s) {
  switch (s) {
    case RequestStatus.completed:
      return AppColors.success;
    case RequestStatus.submitted:
      return AppColors.accent;
    case RequestStatus.accepted:
    case RequestStatus.awaitingDropoff:
    case RequestStatus.readyForCollection:
      return AppColors.primaryDark;
    case RequestStatus.declined:
    case RequestStatus.expired:
    case RequestStatus.rejectedAtInspection:
      return AppColors.danger;
    case RequestStatus.cancelled:
      return AppColors.muted;
  }
}
