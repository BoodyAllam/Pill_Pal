import 'package:material_ui/material_ui.dart';

import '../core/app_state.dart';
import '../widgets/common.dart';

/// FR-TRS-01: report a listing or user with category and description.
class ReportScreen extends StatefulWidget {
  const ReportScreen({super.key, required this.target, required this.targetId});

  /// Display name shown at the top.
  final String target;

  /// Listing id sent to the API.
  final String targetId;

  @override
  State<ReportScreen> createState() => _ReportScreenState();
}

class _ReportScreenState extends State<ReportScreen> {
  static const _cats = [
    'report_cat_misuse',
    'report_cat_sale',
    'report_cat_unsafe',
    'report_cat_other',
  ];
  final _form = GlobalKey<FormState>();
  final _desc = TextEditingController();
  String _cat = _cats.first;
  bool _busy = false;

  @override
  void dispose() {
    _desc.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    if (_busy || !_form.currentState!.validate()) return;
    setState(() => _busy = true);
    final err = await context.app.submitReport(
      targetType: 'LISTING',
      targetId: widget.targetId,
      category: _cat,
      text: _desc.text.trim(),
    );
    if (!mounted) return;
    setState(() => _busy = false);
    if (err != null) {
      showMsg(context, context.t(err), error: true);
      return;
    }
    showMsg(context, context.t('report_sent'));
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.t('report_title'))),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Text(widget.target,
                style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            const SizedBox(height: 16),
            DropdownButtonFormField<String>(
              initialValue: _cat,
              decoration: InputDecoration(labelText: context.t('report_category')),
              items: [
                for (final c in _cats)
                  DropdownMenuItem(value: c, child: Text(context.t(c))),
              ],
              onChanged: (v) => setState(() => _cat = v!),
            ),
            const SizedBox(height: 14),
            TextFormField(
              controller: _desc,
              maxLines: 5,
              decoration: InputDecoration(labelText: context.t('report_description')),
              validator: (v) =>
                  (v == null || v.trim().length < 5) ? context.t('required') : null,
            ),
            const SizedBox(height: 20),
            FilledButton(
                onPressed: _busy ? null : _send,
                child: Text(context.t(_busy ? 'loading' : 'submit'))),
          ],
        ),
      ),
    );
  }
}
