import 'package:material_ui/material_ui.dart';

import '../core/app_state.dart';
import '../core/theme.dart';
import '../widgets/common.dart';
import 'add_listing_screen.dart';
import 'home_screen.dart';
import 'notifications_screen.dart';
import 'profile_screens.dart';
import 'requests_screens.dart';
import 'search_screen.dart';

/// Bottom-navigation shell for logged-in users (Donor + Seeker are one account).
class MemberShell extends StatefulWidget {
  const MemberShell({super.key});

  @override
  State<MemberShell> createState() => _MemberShellState();
}

class _MemberShellState extends State<MemberShell> {
  int _index = 0;

  void _go(int i) => setState(() => _index = i);

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final pages = <Widget>[
      HomeScreen(onNavigate: _go),
      const SearchScreen(),
      const AddListingScreen(embedded: true),
      const RequestsScreen(),
      const ProfileScreen(),
    ];
    return Scaffold(
      body: IndexedStack(index: _index, children: pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: _go,
        destinations: [
          NavigationDestination(
            icon: const Icon(Icons.home_outlined),
            selectedIcon: const Icon(Icons.home_rounded),
            label: context.t('nav_home'),
          ),
          NavigationDestination(
            icon: const Icon(Icons.search_rounded),
            selectedIcon: const Icon(Icons.search_rounded),
            label: context.t('nav_find'),
          ),
          NavigationDestination(
            icon: const Icon(Icons.add_circle_outline_rounded),
            selectedIcon: const Icon(Icons.add_circle_rounded),
            label: context.t('nav_donate'),
          ),
          NavigationDestination(
            icon: Badge(
              isLabelVisible: app.pendingIncomingCount > 0,
              label: Text('${app.pendingIncomingCount}'),
              child: const Icon(Icons.swap_horiz_rounded),
            ),
            selectedIcon: const Icon(Icons.swap_horizontal_circle_rounded),
            label: context.t('nav_requests'),
          ),
          NavigationDestination(
            icon: const Icon(Icons.person_outline_rounded),
            selectedIcon: const Icon(Icons.person_rounded),
            label: context.t('nav_profile'),
          ),
        ],
      ),
    );
  }
}

/// Guest: can browse public info and policies only (SRS 2.3).
class GuestShell extends StatelessWidget {
  const GuestShell({super.key});

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            const PillLogo(size: 32),
            const SizedBox(width: 10),
            Text(context.t('app_name')),
          ],
        ),
        actions: const [LanguageToggle2()],
      ),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Text(context.t('hello_guest'),
              style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800)),
          const SizedBox(height: 6),
          Text(context.t('tagline'), style: const TextStyle(color: AppColors.muted)),
          const SizedBox(height: 20),
          const HowItWorks(),
          const SizedBox(height: 16),
          const SafetyBanner(),
          const SectionTitle('•'),
          Card(
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.info_outline_rounded, color: AppColors.primary),
                  title: Text(context.t('about')),
                  trailing: const Icon(Icons.chevron_right_rounded),
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => const AboutScreen()),
                  ),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.policy_outlined, color: AppColors.primary),
                  title: Text(context.t('policies')),
                  trailing: const Icon(Icons.chevron_right_rounded),
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => const PoliciesScreen()),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 24),
          FilledButton(
            onPressed: app.leaveGuest,
            child: Text('${context.t('login')} / ${context.t('create_account')}'),
          ),
        ],
      ),
    );
  }
}

class LanguageToggle2 extends StatelessWidget {
  const LanguageToggle2({super.key});

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    return IconButton(
      tooltip: app.isAr ? 'English' : 'العربية',
      onPressed: () => app.setLanguage(!app.isAr),
      icon: Text(
        app.isAr ? 'EN' : 'ع',
        style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
      ),
    );
  }
}

/// App-bar action showing the unread count and opening notifications.
class NotificationBell extends StatelessWidget {
  const NotificationBell({super.key});

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    return IconButton(
      tooltip: context.t('notifications'),
      onPressed: () => Navigator.push(
        context,
        MaterialPageRoute(builder: (_) => const NotificationsScreen()),
      ),
      icon: Badge(
        isLabelVisible: app.unreadCount > 0,
        label: Text('${app.unreadCount}'),
        child: const Icon(Icons.notifications_none_rounded),
      ),
    );
  }
}
