import 'package:material_ui/material_ui.dart';

import 'api/session_store.dart';
import 'core/app_state.dart';
import 'core/theme.dart';
import 'screens/auth_screens.dart';
import 'screens/shell.dart';

void main() {
  runApp(const PillPalApp());
}

class PillPalApp extends StatefulWidget {
  const PillPalApp({super.key});

  @override
  State<PillPalApp> createState() => _PillPalAppState();
}

class _PillPalAppState extends State<PillPalApp> {
  final AppState _state = AppState(sessionStore: SecureSessionStore());

  @override
  void initState() {
    super.initState();
    _state.restoreSession();
  }

  @override
  void dispose() {
    _state.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AppScope(
      state: _state,
      child: Builder(
        builder: (context) {
          final app = context.app;
          return MaterialApp(
            title: 'PillPal',
            debugShowCheckedModeBanner: false,
            theme: buildTheme(app.isAr),
            locale: Locale(app.isAr ? 'ar' : 'en'),
            supportedLocales: const [Locale('en'), Locale('ar')],
            localizationsDelegates: GlobalMaterialLocalizations.delegates,
            // Direction follows the selected language on every screen.
            builder: (context, child) => Directionality(
              textDirection: app.direction,
              child: child!,
            ),
            home: const RootGate(),
          );
        },
      ),
    );
  }
}

/// Chooses between the auth flow, the guest shell and the member shell.
class RootGate extends StatelessWidget {
  const RootGate({super.key});

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    if (app.isConfigMissing) {
      return Scaffold(
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.settings_ethernet_rounded, size: 56, color: AppColors.danger),
                const SizedBox(height: 16),
                Text(
                  context.t('config_error_title'),
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 8),
                Text(
                  context.t('config_error_body'),
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: AppColors.muted),
                ),
              ],
            ),
          ),
        ),
      );
    }
    if (app.restoring) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    if (app.loggedIn) return const MemberShell();
    if (app.isGuest) return const GuestShell();
    return const WelcomeScreen();
  }
}
