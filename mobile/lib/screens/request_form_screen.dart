import 'dart:typed_data';

import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../core/app_state.dart';
import '../core/data.dart';
import '../core/models.dart';
import '../core/theme.dart';
import '../widgets/common.dart';

/// FR-REQ-01/02/05: quantity, preferred partner, prescription when needed.
class RequestFormScreen extends StatefulWidget {
  const RequestFormScreen({super.key, required this.listing});
  final Listing listing;

  @override
  State<RequestFormScreen> createState() => _RequestFormScreenState();
}

class _RequestFormScreenState extends State<RequestFormScreen> {
  late int _qty = 1;
  late Partner _partner = widget.listing.partner;
  Uint8List? _rx;
  String? _error;
  bool _busy = false;

  Future<void> _pickRx() async {
    final x = await ImagePicker().pickImage(source: ImageSource.gallery, imageQuality: 80);
    if (x == null) return;
    final bytes = await x.readAsBytes();
    if (!mounted) return;
    setState(() {
      _rx = bytes;
      _error = null;
    });
  }

  Future<void> _send() async {
    if (_busy) return;
    final app = context.app;
    setState(() {
      _busy = true;
      _error = null;
    });
    final err = await app.submitRequest(
      listing: widget.listing,
      quantity: _qty,
      partner: _partner,
      hasPrescription: _rx != null,
      prescription: _rx,
    );
    if (!mounted) return;
    setState(() => _busy = false);
    if (err != null) {
      setState(() => _error = err == 'err_request_limit'
          ? context.t(err, {'n': '$kMaxActiveRequests'})
          : context.t(err));
      return;
    }
    await showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        icon: const Icon(Icons.check_circle_rounded, color: AppColors.success, size: 48),
        title: Text(ctx.t('request_sent')),
        content: Text(ctx.t('request_sent_body')),
        actions: [
          FilledButton(
            style: FilledButton.styleFrom(minimumSize: const Size(120, 44)),
            onPressed: () => Navigator.pop(ctx),
            child: Text(ctx.t('close')),
          ),
        ],
      ),
    );
    if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
  }

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final isAr = context.isAr;
    final l = widget.listing;
    return Scaffold(
      appBar: AppBar(title: Text(context.t('request_form'))),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Card(
            child: ListTile(
              leading: const CircleAvatar(
                backgroundColor: AppColors.primaryLight,
                child: Icon(Icons.medication_rounded, color: AppColors.primary),
              ),
              title: Text('${l.name(isAr)} ${l.strength}',
                  style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text('${context.t('quantity')}: ${l.quantity}'),
            ),
          ),
          const SizedBox(height: 8),
          InfoBanner(
            text: context.t('active_requests_count', {
              'a': '${app.activeOutgoingCount}',
              'm': '$kMaxActiveRequests',
            }),
            color: app.activeOutgoingCount >= kMaxActiveRequests
                ? AppColors.danger
                : AppColors.info,
          ),
          SectionTitle(context.t('required_quantity')),
          Card(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              child: Row(
                children: [
                  IconButton(
                    onPressed: _qty > 1 ? () => setState(() => _qty--) : null,
                    icon: const Icon(Icons.remove_circle_outline_rounded),
                  ),
                  Expanded(
                    child: Text('$_qty',
                        textAlign: TextAlign.center,
                        style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
                  ),
                  IconButton(
                    onPressed: _qty < l.quantity ? () => setState(() => _qty++) : null,
                    icon: const Icon(Icons.add_circle_outline_rounded),
                  ),
                ],
              ),
            ),
          ),
          SectionTitle(context.t('preferred_partner')),
          RadioGroup<String>(
            groupValue: _partner.id,
            onChanged: (id) => setState(() =>
                _partner = app.partners.firstWhere((p) => p.id == id, orElse: () => _partner)),
            child: Column(
              children: [
                for (final p in (app.partners.any((x) => x.id == _partner.id)
                    ? app.partners
                    : [_partner, ...app.partners]))
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Card(
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                        side: BorderSide(
                          color: p.id == _partner.id ? AppColors.primary : AppColors.border,
                          width: p.id == _partner.id ? 2 : 1,
                        ),
                      ),
                      child: RadioListTile<String>(
                        value: p.id,
                        title: Text(p.name(isAr),
                            style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
                        subtitle: Text('${p.address(isAr)}\n${p.hours}',
                            style: const TextStyle(fontSize: 12)),
                        isThreeLine: true,
                      ),
                    ),
                  ),
              ],
            ),
          ),
          if (l.rxRequired) ...[
            SectionTitle(context.t('upload_prescription')),
            InfoBanner(text: context.t('prescription_note'), color: AppColors.info),
            const SizedBox(height: 10),
            if (_rx != null)
              Stack(
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(14),
                    child: Image.memory(_rx!, height: 160, width: double.infinity, fit: BoxFit.cover),
                  ),
                  PositionedDirectional(
                    top: 8,
                    end: 8,
                    child: IconButton.filled(
                      onPressed: () => setState(() => _rx = null),
                      icon: const Icon(Icons.close_rounded),
                    ),
                  ),
                ],
              )
            else
              OutlinedButton.icon(
                onPressed: _pickRx,
                icon: const Icon(Icons.upload_file_rounded),
                label: Text(context.t('upload_prescription')),
              ),
          ],
          const SizedBox(height: 16),
          const SafetyBanner(),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Text(_error!, style: const TextStyle(color: AppColors.danger)),
          ],
          const SizedBox(height: 16),
          FilledButton(
              onPressed: _busy ? null : _send,
              child: Text(context.t(_busy ? 'loading' : 'send_request'))),
        ],
      ),
    );
  }
}
