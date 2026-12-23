import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../core/app_state.dart';
import '../core/models.dart';
import '../core/theme.dart';
import '../core/utils.dart';
import '../widgets/brand.dart';
import '../widgets/common.dart';
import 'profile_screens.dart';

void _backToRoot(BuildContext context) =>
    Navigator.of(context).popUntil((r) => r.isFirst);

void showServerConfigDialog(BuildContext context) {
  final app = context.app;
  final controller = TextEditingController(
      text: app.currentServerUrl.isNotEmpty
          ? app.currentServerUrl
          : 'http://10.0.2.2:3000');
  bool testing = false;
  String? statusMsg;
  bool? isSuccess;

  showDialog(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setDlgState) => AlertDialog(
        title: Row(
          children: [
            const Icon(Icons.cloud_sync_rounded, color: AppColors.primary),
            const SizedBox(width: 8),
            Text(app.isAr ? 'عنوان الخادم' : 'Server Connection'),
          ],
        ),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                app.isAr
                    ? 'أدخل عنوان خادم PillPal (مثل رابط النفق العام أو IP الشبكة):'
                    : 'Enter the PillPal Server URL (e.g., Global Tunnel URL or Local Wi-Fi IP):',
                style: const TextStyle(fontSize: 13, color: AppColors.muted),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: controller,
                textDirection: TextDirection.ltr,
                decoration: const InputDecoration(
                  labelText: 'Server URL',
                  hintText: 'https://xxx.loca.lt or http://192.168.1.5:3000',
                  prefixIcon: Icon(Icons.link_rounded),
                ),
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  ActionChip(
                    label: const Text('Emulator (10.0.2.2)'),
                    onPressed: () =>
                        setDlgState(() => controller.text = 'http://10.0.2.2:3000'),
                  ),
                  ActionChip(
                    label: const Text('Localhost (:3000)'),
                    onPressed: () =>
                        setDlgState(() => controller.text = 'http://localhost:3000'),
                  ),
                ],
              ),
              if (statusMsg != null) ...[
                const SizedBox(height: 10),
                Text(
                  statusMsg!,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.bold,
                    color: (isSuccess ?? false)
                        ? AppColors.success
                        : AppColors.danger,
                  ),
                ),
              ],
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(app.isAr ? 'إلغاء' : 'Cancel'),
          ),
          FilledButton(
            onPressed: testing
                ? null
                : () async {
                    setDlgState(() {
                      testing = true;
                      statusMsg = app.isAr ? 'جارِ الاتصال...' : 'Testing connection...';
                      isSuccess = null;
                    });
                    final url = controller.text.trim();
                    final ok = await app.setServerUrl(url);
                    setDlgState(() {
                      testing = false;
                      isSuccess = ok;
                      statusMsg = ok
                          ? (app.isAr
                              ? 'تم الاتصال بالخادم بنجاح!'
                              : 'Connected to server successfully!')
                          : (app.isAr
                              ? 'تعذر الاتصال بالخادم. تأكد من تشغيل run_server.bat'
                              : 'Failed to reach server. Make sure run_server.bat is open.');
                    });
                    if (ok) {
                      await Future.delayed(const Duration(milliseconds: 600));
                      if (ctx.mounted) Navigator.pop(ctx);
                    }
                  },
            child: Text(app.isAr ? 'حفظ واختبار' : 'Save & Connect'),
          ),
        ],
      ),
    ),
  );
}

// ======================================================================= Welcome
class LanguageToggle extends StatelessWidget {
  const LanguageToggle({super.key});

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    return SegmentedButton<bool>(
      showSelectedIcon: false,
      segments: const [
        ButtonSegment(value: false, label: Text('English')),
        ButtonSegment(value: true, label: Text('العربية')),
      ],
      selected: {app.isAr},
      onSelectionChanged: (s) => app.setLanguage(s.first),
    );
  }
}

class WelcomeScreen extends StatelessWidget {
  const WelcomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      IconButton(
                        icon: const Icon(Icons.settings_ethernet_rounded),
                        tooltip: 'Server Connection',
                        onPressed: () => showServerConfigDialog(context),
                      ),
                      const LanguageToggle(),
                    ],
                  ),
                  const SizedBox(height: 32),
                  Center(child: PillBrand(size: 56, tagline: context.t('tagline'))),
                  const SizedBox(height: 32),
                  Text(
                    context.t('welcome_title'),
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 10),
                  Text(
                    context.t('welcome_body'),
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: AppColors.muted, height: 1.5),
                  ),
                  if (context.app.allowOfflineDemo) ...[
                    const SizedBox(height: 16),
                    InfoBanner(
                      text: context.t('offline_demo_banner'),
                      color: AppColors.info,
                      icon: Icons.science_outlined,
                    ),
                  ],
                  const SizedBox(height: 24),
                  FilledButton(
                    onPressed: () => Navigator.push(
                      context,
                      MaterialPageRoute(builder: (_) => const RegisterScreen()),
                    ),
                    child: Text(context.t('create_account')),
                  ),
                  const SizedBox(height: 12),
                  OutlinedButton(
                    onPressed: () => Navigator.push(
                      context,
                      MaterialPageRoute(builder: (_) => const LoginScreen()),
                    ),
                    child: Text(context.t('login')),
                  ),
                  const SizedBox(height: 8),
                  TextButton(
                    onPressed: context.app.continueAsGuest,
                    child: Text(context.t('continue_guest')),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// ====================================================================== Register
class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});

  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _mobile = TextEditingController();
  final _pw = TextEditingController();
  final _pw2 = TextEditingController();
  Governorate? _gov;
  bool _accepted = false;
  bool _showPolicyError = false;
  bool _obscure = true;
  bool _busy = false;

  @override
  void dispose() {
    _name.dispose();
    _mobile.dispose();
    _pw.dispose();
    _pw2.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy) return;
    final okForm = _form.currentState!.validate();
    setState(() => _showPolicyError = !_accepted);
    if (!okForm || !_accepted) return;
    setState(() => _busy = true);
    final err = await context.app.register(
      name: _name.text.trim(),
      mobile: _mobile.text.trim(),
      password: _pw.text,
      gov: _gov!,
    );
    if (!mounted) return;
    setState(() => _busy = false);
    if (err != null) {
      showMsg(context, context.t(err), error: true);
      return;
    }
    Navigator.push(
      context,
      MaterialPageRoute(builder: (_) => const OtpScreen(reset: false)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isAr = context.isAr;
    return Scaffold(
      appBar: AppBar(title: Text(context.t('create_account'))),
      body: SafeArea(
        child: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              TextFormField(
                controller: _name,
                textInputAction: TextInputAction.next,
                decoration: InputDecoration(labelText: context.t('full_name')),
                validator: (v) =>
                    (v == null || v.trim().length < 3) ? context.t('err_name') : null,
              ),
              const SizedBox(height: 14),
              TextFormField(
                controller: _mobile,
                keyboardType: TextInputType.phone,
                textDirection: TextDirection.ltr,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                maxLength: 11,
                decoration: InputDecoration(
                  labelText: context.t('mobile'),
                  hintText: context.t('mobile_hint'),
                  counterText: '',
                  prefixIcon: const Icon(Icons.phone_iphone_rounded),
                ),
                validator: (v) =>
                    isValidMobile(v ?? '') ? null : context.t('err_mobile'),
              ),
              const SizedBox(height: 14),
              DropdownButtonFormField<Governorate>(
                initialValue: _gov,
                decoration: InputDecoration(labelText: context.t('governorate')),
                items: [
                  for (final g in context.app.governorates)
                    DropdownMenuItem(value: g, child: Text(g.label(isAr))),
                ],
                onChanged: (g) => setState(() => _gov = g),
                validator: (v) => v == null ? context.t('required') : null,
              ),
              const SizedBox(height: 14),
              TextFormField(
                controller: _pw,
                obscureText: _obscure,
                textDirection: TextDirection.ltr,
                decoration: InputDecoration(
                  labelText: context.t('password'),
                  suffixIcon: IconButton(
                    icon: Icon(_obscure ? Icons.visibility_off : Icons.visibility),
                    onPressed: () => setState(() => _obscure = !_obscure),
                  ),
                ),
                validator: (v) =>
                    isValidPassword(v ?? '') ? null : context.t('err_password'),
              ),
              const SizedBox(height: 14),
              TextFormField(
                controller: _pw2,
                obscureText: _obscure,
                textDirection: TextDirection.ltr,
                decoration: InputDecoration(labelText: context.t('confirm_password')),
                validator: (v) =>
                    v == _pw.text ? null : context.t('err_password_match'),
              ),
              const SizedBox(height: 16),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                controlAffinity: ListTileControlAffinity.leading,
                value: _accepted,
                onChanged: (v) => setState(() {
                  _accepted = v ?? false;
                  _showPolicyError = false;
                }),
                title: Text(context.t('accept_all_policies'),
                    style: const TextStyle(fontSize: 14)),
                subtitle: TextButton(
                  style: TextButton.styleFrom(
                    padding: EdgeInsets.zero,
                    alignment: AlignmentDirectional.centerStart,
                    minimumSize: const Size(0, 32),
                  ),
                  onPressed: () => Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => const PoliciesScreen()),
                  ),
                  child: Text(context.t('policies')),
                ),
              ),
              if (_showPolicyError)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text(context.t('err_accept_policies'),
                      style: const TextStyle(color: AppColors.danger, fontSize: 13)),
                ),
              const SizedBox(height: 8),
              FilledButton(
                  onPressed: _busy ? null : _submit,
                  child: Text(context.t(_busy ? 'loading' : 'continue'))),
              const SizedBox(height: 8),
              Wrap(
                alignment: WrapAlignment.center,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(context.t('already_have_account'),
                      style: const TextStyle(color: AppColors.muted)),
                  TextButton(
                    onPressed: () => Navigator.pushReplacement(
                      context,
                      MaterialPageRoute(builder: (_) => const LoginScreen()),
                    ),
                    child: Text(context.t('login')),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ========================================================================== OTP
/// FR-UAM-02: 6 digits, valid 5 minutes, max 3 attempts, resend after 60 s.
class OtpScreen extends StatefulWidget {
  const OtpScreen({super.key, required this.reset});
  final bool reset;

  @override
  State<OtpScreen> createState() => _OtpScreenState();
}

class _OtpScreenState extends State<OtpScreen> {
  static const _validity = Duration(minutes: 5);
  static const _resendAfter = 60;
  static const _maxAttempts = 3;

  final _code = TextEditingController();
  Timer? _timer;
  late DateTime _expiresAt;
  int _resendLeft = _resendAfter;
  int _attempts = 0;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _startCycle();
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      setState(() {
        if (_resendLeft > 0) _resendLeft--;
      });
    });
  }

  void _startCycle() {
    _expiresAt = DateTime.now().add(_validity);
    _resendLeft = _resendAfter;
    _attempts = 0;
    _error = null;
    _code.clear();
  }

  @override
  void dispose() {
    _timer?.cancel();
    _code.dispose();
    super.dispose();
  }

  Duration get _remaining {
    final d = _expiresAt.difference(DateTime.now());
    return d.isNegative ? Duration.zero : d;
  }

  String _fmt(Duration d) =>
      '${d.inMinutes.toString().padLeft(2, '0')}:${(d.inSeconds % 60).toString().padLeft(2, '0')}';

  Future<void> _verify() async {
    if (_busy || _code.text.length != 6) return;
    if (_remaining == Duration.zero) {
      setState(() => _error = context.t('otp_expired'));
      return;
    }
    if (_attempts >= _maxAttempts) {
      setState(() => _error = context.t('otp_locked'));
      return;
    }
    final app = context.app;
    setState(() => _busy = true);
    final err = widget.reset
        ? await app.verifyResetCode(_code.text)
        : await app.verifyOtp(_code.text);
    if (!mounted) return;
    setState(() => _busy = false);
    if (err == null) {
      if (widget.reset) {
        Navigator.pushReplacement(
          context,
          MaterialPageRoute(builder: (_) => const NewPasswordScreen()),
        );
      } else {
        _backToRoot(context);
      }
      return;
    }
    setState(() {
      _code.clear();
      if (err == 'otp_wrong') {
        _attempts++;
        // The server knows the real number of tries left.
        final left = app.otpAttemptsLeft ?? (_maxAttempts - _attempts);
        _error = left <= 0
            ? context.t('otp_locked')
            : context.t('otp_wrong', {'n': '$left'});
      } else {
        if (err == 'otp_locked') _attempts = _maxAttempts;
        _error = context.t(err);
      }
    });
  }

  Future<void> _resend() async {
    final err = await context.app.resendOtp();
    if (!mounted) return;
    if (err != null) {
      showMsg(context, context.t(err), error: true);
      return;
    }
    setState(_startCycle);
    showMsg(context, context.t('otp_sent_again'));
  }

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    return Scaffold(
      appBar: AppBar(title: Text(context.t('otp_title'))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            const Center(child: PillLogo(size: 64)),
            const SizedBox(height: 20),
            Text(
              context.t('otp_sent', {'m': app.pendingMobile ?? ''}),
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 16),
            ),
            const SizedBox(height: 6),
            if (app.showDemoControls)
              Text(
                context.t('otp_demo_hint', {'c': AppState.demoOtp}),
                textAlign: TextAlign.center,
                style: const TextStyle(color: AppColors.muted),
              ),
            const SizedBox(height: 24),
            TextField(
              controller: _code,
              autofocus: true,
              keyboardType: TextInputType.number,
              textAlign: TextAlign.center,
              textDirection: TextDirection.ltr,
              maxLength: 6,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              style: const TextStyle(fontSize: 30, letterSpacing: 10, fontWeight: FontWeight.w800),
              decoration: InputDecoration(counterText: '', errorText: _error),
              onChanged: (v) {
                if (v.length == 6) _verify();
              },
            ),
            const SizedBox(height: 8),
            Text(
              context.t('otp_valid_for', {'t': _fmt(_remaining)}),
              textAlign: TextAlign.center,
              style: const TextStyle(color: AppColors.muted),
            ),
            const SizedBox(height: 20),
            FilledButton(
                onPressed: _busy ? null : _verify,
                child: Text(context.t(_busy ? 'loading' : 'verify'))),
            const SizedBox(height: 8),
            TextButton(
              onPressed: _resendLeft == 0 ? _resend : null,
              child: Text(
                _resendLeft == 0
                    ? context.t('resend_code')
                    : context.t('resend_in', {'s': '$_resendLeft'}),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ======================================================================== Login
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _form = GlobalKey<FormState>();
  final _id = TextEditingController();
  final _pw = TextEditingController();
  bool _obscure = true;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _id.dispose();
    _pw.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy || !_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final err = await context.app.login(_id.text, _pw.text);
    if (!mounted) return;
    setState(() => _busy = false);
    if (err == null) {
      _backToRoot(context);
    } else {
      setState(() => _error = context.t(err));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(context.t('login')),
        actions: [
          IconButton(
            icon: const Icon(Icons.settings_ethernet_rounded),
            tooltip: 'Server Connection',
            onPressed: () => showServerConfigDialog(context),
          ),
        ],
      ),
      body: SafeArea(
        child: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              const SizedBox(height: 8),
              const Center(child: PillLogo(size: 64)),
              const SizedBox(height: 24),
              TextFormField(
                controller: _id,
                textDirection: TextDirection.ltr,
                textInputAction: TextInputAction.next,
                decoration: InputDecoration(
                  labelText: context.t('mobile_or_email'),
                  prefixIcon: const Icon(Icons.person_outline_rounded),
                ),
                validator: (v) {
                  final s = (v ?? '').trim();
                  return (isValidMobile(s) || isValidEmail(s))
                      ? null
                      : context.t('err_mobile');
                },
              ),
              const SizedBox(height: 14),
              TextFormField(
                controller: _pw,
                obscureText: _obscure,
                textDirection: TextDirection.ltr,
                onFieldSubmitted: (_) => _submit(),
                decoration: InputDecoration(
                  labelText: context.t('password'),
                  prefixIcon: const Icon(Icons.lock_outline_rounded),
                  suffixIcon: IconButton(
                    icon: Icon(_obscure ? Icons.visibility_off : Icons.visibility),
                    onPressed: () => setState(() => _obscure = !_obscure),
                  ),
                ),
                validator: (v) =>
                    (v == null || v.isEmpty) ? context.t('required') : null,
              ),
              if (_error != null) ...[
                Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: Text(_error!,
                      style: const TextStyle(color: AppColors.danger)),
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  icon: const Icon(Icons.cloud_sync_rounded, size: 18),
                  label: Text(context.app.isAr
                      ? 'تغيير عنوان الخادم (السيرفر)'
                      : 'Change Server Address'),
                  style: OutlinedButton.styleFrom(
                    visualDensity: VisualDensity.compact,
                    foregroundColor: AppColors.primary,
                  ),
                  onPressed: () => showServerConfigDialog(context),
                ),
              ],
              Align(
                alignment: AlignmentDirectional.centerEnd,
                child: TextButton(
                  onPressed: () => Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => const ForgotPasswordScreen()),
                  ),
                  child: Text(context.t('forgot_password')),
                ),
              ),
              const SizedBox(height: 8),
              FilledButton(
                  onPressed: _busy ? null : _submit,
                  child: Text(context.t(_busy ? 'loading' : 'login'))),
              if (context.app.showDemoControls) ...[
                const SizedBox(height: 16),
                InfoBanner(text: context.t('demo_login_hint'), icon: Icons.science_outlined),
              ],
              const SizedBox(height: 12),
              Wrap(
                alignment: WrapAlignment.center,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(context.t('no_account'),
                      style: const TextStyle(color: AppColors.muted)),
                  TextButton(
                    onPressed: () => Navigator.pushReplacement(
                      context,
                      MaterialPageRoute(builder: (_) => const RegisterScreen()),
                    ),
                    child: Text(context.t('create_account')),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ================================================================ Forgot password
class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  final _form = GlobalKey<FormState>();
  final _mobile = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _mobile.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    if (_busy || !_form.currentState!.validate()) return;
    setState(() => _busy = true);
    final err = await context.app.startPasswordReset(_mobile.text.trim());
    if (!mounted) return;
    setState(() => _busy = false);
    if (err != null) {
      showMsg(context, context.t(err), error: true);
      return;
    }
    Navigator.push(
      context,
      MaterialPageRoute(builder: (_) => const OtpScreen(reset: true)),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.t('reset_password'))),
      body: SafeArea(
        child: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              Text(context.t('reset_intro'),
                  style: const TextStyle(color: AppColors.muted, height: 1.5)),
              const SizedBox(height: 20),
              TextFormField(
                controller: _mobile,
                keyboardType: TextInputType.phone,
                textDirection: TextDirection.ltr,
                maxLength: 11,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                decoration: InputDecoration(
                  labelText: context.t('mobile'),
                  counterText: '',
                  prefixIcon: const Icon(Icons.phone_iphone_rounded),
                ),
                validator: (v) =>
                    isValidMobile(v ?? '') ? null : context.t('err_mobile'),
              ),
              const SizedBox(height: 20),
              FilledButton(
                  onPressed: _busy ? null : _send,
                  child: Text(context.t(_busy ? 'loading' : 'send_code'))),
            ],
          ),
        ),
      ),
    );
  }
}

class NewPasswordScreen extends StatefulWidget {
  const NewPasswordScreen({super.key});

  @override
  State<NewPasswordScreen> createState() => _NewPasswordScreenState();
}

class _NewPasswordScreenState extends State<NewPasswordScreen> {
  final _form = GlobalKey<FormState>();
  final _pw = TextEditingController();
  final _pw2 = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _pw.dispose();
    _pw2.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_busy || !_form.currentState!.validate()) return;
    setState(() => _busy = true);
    final err = await context.app.completePasswordReset(_pw.text);
    if (!mounted) return;
    setState(() => _busy = false);
    if (err != null) {
      showMsg(context, context.t(err), error: true);
      // A wrong / expired code is only detected here by the server.
      if (err.startsWith('otp_')) _backToRoot(context);
      return;
    }
    showMsg(context, context.t('password_reset_done'));
    _backToRoot(context);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.t('new_password'))),
      body: SafeArea(
        child: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              TextFormField(
                controller: _pw,
                obscureText: true,
                textDirection: TextDirection.ltr,
                decoration: InputDecoration(labelText: context.t('new_password')),
                validator: (v) =>
                    isValidPassword(v ?? '') ? null : context.t('err_password'),
              ),
              const SizedBox(height: 14),
              TextFormField(
                controller: _pw2,
                obscureText: true,
                textDirection: TextDirection.ltr,
                decoration: InputDecoration(labelText: context.t('confirm_password')),
                validator: (v) =>
                    v == _pw.text ? null : context.t('err_password_match'),
              ),
              const SizedBox(height: 20),
              FilledButton(
                  onPressed: _busy ? null : _save,
                  child: Text(context.t(_busy ? 'loading' : 'save'))),
            ],
          ),
        ),
      ),
    );
  }
}
