import 'package:material_ui/material_ui.dart';

import '../core/app_state.dart';
import '../core/models.dart';
import '../core/theme.dart';
import '../core/utils.dart';
import '../widgets/common.dart';
import 'notifications_screen.dart';
import 'shell.dart';

class ProfileScreen extends StatelessWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final u = app.user!;
    final isAr = context.isAr;

    return Scaffold(
      appBar: AppBar(
        title: Text(context.t('profile')),
        actions: const [NotificationBell()],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 30,
                    backgroundColor: AppColors.primary,
                    child: Text(
                      u.name.isEmpty ? '?' : u.name.characters.first.toUpperCase(),
                      style: const TextStyle(
                          color: Colors.white, fontSize: 26, fontWeight: FontWeight.w800),
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(u.name,
                            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                        const SizedBox(height: 2),
                        Text(u.mobile,
                            textDirection: TextDirection.ltr,
                            style: const TextStyle(color: AppColors.muted)),
                        Text(u.governorate.label(isAr),
                            style: const TextStyle(color: AppColors.muted)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: Column(
              children: [
                _tile(context, Icons.edit_outlined, context.t('edit_profile'),
                    () => _push(context, const EditProfileScreen())),
                const Divider(height: 1),
                _tile(context, Icons.lock_reset_rounded, context.t('change_password'),
                    () => _push(context, const ChangePasswordScreen())),
                const Divider(height: 1),
                _tile(context, Icons.notifications_outlined, context.t('notification_prefs'),
                    () => _push(context, const NotificationPrefsScreen())),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.language_rounded, color: AppColors.primary),
                  title: Text(context.t('language')),
                  trailing: SegmentedButton<bool>(
                    showSelectedIcon: false,
                    style: const ButtonStyle(visualDensity: VisualDensity.compact),
                    segments: const [
                      ButtonSegment(value: false, label: Text('EN')),
                      ButtonSegment(value: true, label: Text('ع')),
                    ],
                    selected: {isAr},
                    onSelectionChanged: (s) => app.setLanguage(s.first),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: Column(
              children: [
                _tile(context, Icons.policy_outlined, context.t('policies'),
                    () => _push(context, const PoliciesScreen())),
                const Divider(height: 1),
                _tile(context, Icons.info_outline_rounded, context.t('about'),
                    () => _push(context, const AboutScreen())),
              ],
            ),
          ),
                  if (app.showDemoControls) ...[
                    const SizedBox(height: 12),
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                const Icon(Icons.science_outlined, color: AppColors.info),
                                const SizedBox(width: 8),
                                Text(context.t('demo_tools'),
                                    style: const TextStyle(fontWeight: FontWeight.w800)),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Text(context.t('demo_note'),
                                style: const TextStyle(color: AppColors.muted, fontSize: 12.5)),
                            const SizedBox(height: 12),
                            OutlinedButton(
                              onPressed: () async {
                                final err = await app.demoAdvance();
                                if (!context.mounted) return;
                                showMsg(
                                    context,
                                    context.t(err ?? 'demo_advance_done'),
                                    error: err != null);
                              },
                              child: Text(context.t('demo_advance')),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
          const SizedBox(height: 12),
          Card(
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.logout_rounded, color: AppColors.danger),
                  title: Text(context.t('logout'),
                      style: const TextStyle(color: AppColors.danger)),
                  onTap: () async {
                    final ok = await confirmDialog(
                      context,
                      title: context.t('logout'),
                      body: context.t('logout_confirm'),
                      confirmLabel: context.t('logout'),
                      danger: true,
                    );
                    if (ok) app.logout();
                  },
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.delete_forever_outlined, color: AppColors.danger),
                  title: Text(context.t('delete_account'),
                      style: const TextStyle(color: AppColors.danger)),
                  onTap: () async {
                    final ok = await confirmDialog(
                      context,
                      title: context.t('delete_account'),
                      body: context.t('delete_account_body'),
                      confirmLabel: context.t('delete'),
                      danger: true,
                    );
                    if (!ok) return;
                    final err = await app.deleteAccount();
                    if (err != null && context.mounted) {
                      showMsg(context, context.t(err), error: true);
                    }
                  },
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _tile(BuildContext context, IconData icon, String title, VoidCallback onTap) =>
      ListTile(
        leading: Icon(icon, color: AppColors.primary),
        title: Text(title),
        trailing: Icon(
          context.isAr ? Icons.chevron_left_rounded : Icons.chevron_right_rounded,
        ),
        onTap: onTap,
      );

  void _push(BuildContext context, Widget page) =>
      Navigator.push(context, MaterialPageRoute(builder: (_) => page));
}

// =================================================================== Edit profile
class EditProfileScreen extends StatefulWidget {
  const EditProfileScreen({super.key});

  @override
  State<EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends State<EditProfileScreen> {
  final _form = GlobalKey<FormState>();
  late final _name = TextEditingController(text: context.app.user!.name);
  late final _email = TextEditingController(text: context.app.user!.email ?? '');
  late Governorate _gov = context.app.user!.governorate;

  bool _busy = false;

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_busy || !_form.currentState!.validate()) return;
    setState(() => _busy = true);
    final err = await context.app.updateProfile(
      name: _name.text.trim(),
      email: _email.text.trim(),
      gov: _gov,
    );
    if (!mounted) return;
    setState(() => _busy = false);
    if (err != null) {
      showMsg(context, context.t(err), error: true);
      return;
    }
    showMsg(context, context.t('profile_updated'));
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final isAr = context.isAr;
    return Scaffold(
      appBar: AppBar(title: Text(context.t('edit_profile'))),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            TextFormField(
              controller: _name,
              decoration: InputDecoration(labelText: context.t('full_name')),
              validator: (v) =>
                  (v == null || v.trim().length < 3) ? context.t('err_name') : null,
            ),
            const SizedBox(height: 14),
            TextFormField(
              controller: _email,
              keyboardType: TextInputType.emailAddress,
              textDirection: TextDirection.ltr,
              decoration: InputDecoration(
                  labelText: '${context.t('email')} (${context.t('optional')})'),
              validator: (v) => (v == null || v.trim().isEmpty || isValidEmail(v))
                  ? null
                  : context.t('err_email'),
            ),
            const SizedBox(height: 14),
            DropdownButtonFormField<Governorate>(
              initialValue: _gov != null && context.app.governorates.contains(_gov) ? _gov : null,
              decoration: InputDecoration(labelText: context.t('governorate')),
              items: [
                for (final g in context.app.governorates)
                  DropdownMenuItem(value: g, child: Text(g.label(isAr))),
              ],
              onChanged: (g) => setState(() => _gov = g!),
            ),
            const SizedBox(height: 20),
            FilledButton(
                onPressed: _busy ? null : _save,
                child: Text(context.t(_busy ? 'loading' : 'save'))),
          ],
        ),
      ),
    );
  }
}

class ChangePasswordScreen extends StatefulWidget {
  const ChangePasswordScreen({super.key});

  @override
  State<ChangePasswordScreen> createState() => _ChangePasswordScreenState();
}

class _ChangePasswordScreenState extends State<ChangePasswordScreen> {
  final _form = GlobalKey<FormState>();
  final _old = TextEditingController();
  final _new = TextEditingController();
  final _new2 = TextEditingController();
  String? _oldError;

  @override
  void dispose() {
    _old.dispose();
    _new.dispose();
    _new2.dispose();
    super.dispose();
  }

  bool _busy = false;

  Future<void> _save() async {
    if (_busy) return;
    setState(() => _oldError = null);
    if (!_form.currentState!.validate()) return;
    setState(() => _busy = true);
    final err = await context.app.changePassword(_old.text, _new.text);
    if (!mounted) return;
    setState(() => _busy = false);
    if (err == 'err_current_password') {
      setState(() => _oldError = context.t(err!));
      return;
    }
    if (err != null) {
      showMsg(context, context.t(err), error: true);
      return;
    }
    if (context.app.useApi) {
      showMsg(context, context.t('password_changed_relogin'));
      Navigator.of(context).popUntil((r) => r.isFirst);
      return;
    }
    showMsg(context, context.t('password_changed'));
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.t('change_password'))),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            TextFormField(
              controller: _old,
              obscureText: true,
              textDirection: TextDirection.ltr,
              decoration: InputDecoration(
                labelText: context.t('current_password'),
                errorText: _oldError,
              ),
              validator: (v) =>
                  (v == null || v.isEmpty) ? context.t('required') : null,
            ),
            const SizedBox(height: 14),
            TextFormField(
              controller: _new,
              obscureText: true,
              textDirection: TextDirection.ltr,
              decoration: InputDecoration(labelText: context.t('new_password')),
              validator: (v) =>
                  isValidPassword(v ?? '') ? null : context.t('err_password'),
            ),
            const SizedBox(height: 14),
            TextFormField(
              controller: _new2,
              obscureText: true,
              textDirection: TextDirection.ltr,
              decoration: InputDecoration(labelText: context.t('confirm_password')),
              validator: (v) =>
                  v == _new.text ? null : context.t('err_password_match'),
            ),
            const SizedBox(height: 20),
            FilledButton(
                onPressed: _busy ? null : _save,
                child: Text(context.t(_busy ? 'loading' : 'save'))),
          ],
        ),
      ),
    );
  }
}

// ==================================================================== Policies
class PoliciesScreen extends StatelessWidget {
  const PoliciesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final items = [
      (context.t('terms_of_use'), context.t('terms_body'), Icons.gavel_rounded),
      (context.t('privacy_notice'), context.t('privacy_body'), Icons.privacy_tip_outlined),
      (context.t('safety_policy'), context.t('safety_body'), Icons.health_and_safety_outlined),
    ];
    return Scaffold(
      appBar: AppBar(title: Text(context.t('policies'))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          for (final it in items)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Card(
                child: ExpansionTile(
                  shape: const Border(),
                  collapsedShape: const Border(),
                  leading: Icon(it.$3, color: AppColors.primary),
                  title: Text(it.$1, style: const TextStyle(fontWeight: FontWeight.w700)),
                  childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                  expandedCrossAxisAlignment: CrossAxisAlignment.start,
                  children: [Text(it.$2, style: const TextStyle(height: 1.6))],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class AboutScreen extends StatelessWidget {
  const AboutScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.t('about'))),
      body: ListView(
        padding: const EdgeInsets.all(24),
        children: [
          const Center(child: PillLogo(size: 88)),
          const SizedBox(height: 16),
          Text(context.t('app_name'),
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w900)),
          Text(context.t('tagline'),
              textAlign: TextAlign.center,
              style: const TextStyle(color: AppColors.muted)),
          const SizedBox(height: 24),
          Text(context.t('about_body'), style: const TextStyle(height: 1.6, fontSize: 15)),
          const SizedBox(height: 16),
          const SafetyBanner(),
        ],
      ),
    );
  }
}
