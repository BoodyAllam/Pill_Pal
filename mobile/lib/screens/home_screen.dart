import 'package:material_ui/material_ui.dart';

import '../core/app_state.dart';
import '../core/models.dart';
import '../core/theme.dart';
import '../widgets/common.dart';
import 'notifications_screen.dart';
import 'shell.dart';

class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key, required this.onNavigate});
  final ValueChanged<int> onNavigate;

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final waiting = app.pendingIncomingCount;
    final ready = app.outgoing
        .where((r) => r.status == RequestStatus.readyForCollection)
        .length;
    final unread = app.unreadCount;

    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            const PillLogo(size: 32),
            const SizedBox(width: 10),
            Text(context.t('app_name')),
          ],
        ),
        actions: const [LanguageToggle2(), NotificationBell()],
      ),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Text(
            context.t('hello', {'n': app.user!.name.split(' ').first}),
            style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 4),
          Text(context.t('tagline'), style: const TextStyle(color: AppColors.muted)),
          const SizedBox(height: 20),
          Row(
            children: [
              Expanded(
                child: _ActionTile(
                  icon: Icons.volunteer_activism_rounded,
                  color: AppColors.primary,
                  title: context.t('home_donate_title'),
                  subtitle: context.t('home_donate_sub'),
                  onTap: () => onNavigate(2),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _ActionTile(
                  icon: Icons.travel_explore_rounded,
                  color: AppColors.info,
                  title: context.t('home_find_title'),
                  subtitle: context.t('home_find_sub'),
                  onTap: () => onNavigate(1),
                ),
              ),
            ],
          ),
          if (waiting + ready + unread > 0) ...[
            SectionTitle(context.t('needs_attention')),
            Card(
              child: Column(
                children: [
                  if (waiting > 0)
                    ListTile(
                      leading: const Icon(Icons.inbox_rounded, color: AppColors.accent),
                      title: Text(context.t('n_requests_waiting', {'n': '$waiting'})),
                      trailing: const Icon(Icons.chevron_right_rounded),
                      onTap: () => onNavigate(3),
                    ),
                  if (ready > 0)
                    ListTile(
                      leading: const Icon(Icons.qr_code_2_rounded, color: AppColors.primary),
                      title: Text(context.t('ready_collect', {'n': '$ready'})),
                      trailing: const Icon(Icons.chevron_right_rounded),
                      onTap: () => onNavigate(3),
                    ),
                  if (unread > 0)
                    ListTile(
                      leading: const Icon(Icons.notifications_active_outlined,
                          color: AppColors.info),
                      title: Text(context.t('n_unread', {'n': '$unread'})),
                      trailing: const Icon(Icons.chevron_right_rounded),
                      onTap: () => Navigator.push(
                        context,
                        MaterialPageRoute(builder: (_) => const NotificationsScreen()),
                      ),
                    ),
                ],
              ),
            ),
          ],
          SectionTitle(context.t('how_it_works')),
          const HowItWorks(),
          const SizedBox(height: 16),
          InfoBanner(
            text: context.t('free_notice'),
            color: AppColors.primary,
            icon: Icons.favorite_border_rounded,
          ),
          const SizedBox(height: 12),
          const SafetyBanner(),
        ],
      ),
    );
  }
}

class _ActionTile extends StatelessWidget {
  const _ActionTile({
    required this.icon,
    required this.color,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });
  final IconData icon;
  final Color color;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              CircleAvatar(
                backgroundColor: color.withValues(alpha: 0.12),
                child: Icon(icon, color: color),
              ),
              const SizedBox(height: 12),
              Text(title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
              const SizedBox(height: 4),
              Text(subtitle, style: const TextStyle(color: AppColors.muted, fontSize: 12.5)),
            ],
          ),
        ),
      ),
    );
  }
}

/// The four-step operational workflow from SRS 2.2.
class HowItWorks extends StatelessWidget {
  const HowItWorks({super.key});

  @override
  Widget build(BuildContext context) {
    const icons = [
      Icons.edit_note_rounded,
      Icons.fact_check_rounded,
      Icons.search_rounded,
      Icons.local_pharmacy_rounded,
    ];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            for (var i = 0; i < 4; i++)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    CircleAvatar(
                      radius: 20,
                      backgroundColor: AppColors.primaryLight,
                      child: Icon(icons[i], color: AppColors.primary, size: 22),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('${i + 1}. ${context.t('step${i + 1}_title')}',
                              style: const TextStyle(fontWeight: FontWeight.w700)),
                          const SizedBox(height: 2),
                          Text(context.t('step${i + 1}_body'),
                              style: const TextStyle(color: AppColors.muted, fontSize: 13)),
                        ],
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
