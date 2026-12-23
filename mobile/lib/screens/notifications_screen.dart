import 'package:material_ui/material_ui.dart';

import '../core/app_state.dart';
import '../core/theme.dart';
import '../core/utils.dart';
import '../widgets/common.dart';

class NotificationsScreen extends StatelessWidget {
  const NotificationsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final isAr = context.isAr;
    final list = app.notifications;
    return Scaffold(
      appBar: AppBar(
        title: Text(context.t('notifications')),
        actions: [
          if (app.unreadCount > 0)
            TextButton(
              onPressed: app.markAllRead,
              child: Text(context.t('mark_all_read')),
            ),
          IconButton(
            tooltip: context.t('notification_prefs'),
            icon: const Icon(Icons.tune_rounded),
            onPressed: () => Navigator.push(
              context,
              MaterialPageRoute(builder: (_) => const NotificationPrefsScreen()),
            ),
          ),
        ],
      ),
      body: list.isEmpty
          ? EmptyState(
              icon: Icons.notifications_off_outlined,
              title: context.t('no_notifications'),
            )
          : RefreshIndicator(
              onRefresh: () => app.refresh(),
              child: ListView.separated(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(16),
              itemCount: list.length,
              separatorBuilder: (_, _) => const SizedBox(height: 8),
              itemBuilder: (_, i) {
                final n = list[i];
                return Card(
                  color: n.read ? Colors.white : AppColors.primaryLight,
                  child: ListTile(
                    onTap: () => app.markRead(n),
                    leading: CircleAvatar(
                      backgroundColor: n.mandatory
                          ? const Color(0xFFFFF4DB)
                          : Colors.white,
                      child: Icon(
                        n.mandatory
                            ? Icons.health_and_safety_rounded
                            : Icons.notifications_rounded,
                        color: n.mandatory ? const Color(0xFFB7791F) : AppColors.primary,
                      ),
                    ),
                    title: Text(
                      n.text(isAr),
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: n.read ? FontWeight.w500 : FontWeight.w700,
                      ),
                    ),
                    subtitle: Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        '${formatDateTime(n.time)}${n.mandatory ? '  -  ${context.t('mandatory')}' : ''}',
                        style: const TextStyle(fontSize: 12),
                      ),
                    ),
                  ),
                );
              },
            )),
    );
  }
}

/// FR-NTF-03: preferences per channel; mandatory safety notices stay on.
class NotificationPrefsScreen extends StatelessWidget {
  const NotificationPrefsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    return Scaffold(
      appBar: AppBar(title: Text(context.t('notification_prefs'))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Column(
              children: [
                SwitchListTile(
                  title: Text(context.t('pref_push')),
                  value: app.prefPush,
                  onChanged: (v) => app.setPref(push: v),
                ),
                const Divider(height: 1),
                SwitchListTile(
                  title: Text(context.t('pref_sms')),
                  value: app.prefSms,
                  onChanged: (v) => app.setPref(sms: v),
                ),
                const Divider(height: 1),
                SwitchListTile(
                  title: Text(context.t('pref_email')),
                  value: app.prefEmail,
                  onChanged: (v) => app.setPref(email: v),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          InfoBanner(
            text: context.t('pref_mandatory'),
            color: AppColors.accent,
            icon: Icons.lock_outline_rounded,
          ),
        ],
      ),
    );
  }
}
