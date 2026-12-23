import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../core/app_state.dart';
import '../core/data.dart';
import '../core/models.dart';
import '../core/theme.dart';
import '../core/utils.dart';
import '../widgets/common.dart';
import 'listing_detail_screen.dart';

/// FR-LST-01..06. A 4-step form keeps listing time under 3 minutes (NFR-USA-02).
/// When [embedded] it lives in the "Donate" tab and shows "My listings" too.
class AddListingScreen extends StatelessWidget {
  const AddListingScreen({super.key, this.embedded = false});
  final bool embedded;

  @override
  Widget build(BuildContext context) {
    if (!embedded) return const _AddListingFlow();
    final app = context.app;
    if (!app.loggedIn) {
      return const SizedBox.shrink();
    }
    final mine = app.myListings;
    return Scaffold(
      appBar: AppBar(
        title: Text(context.t('my_listings')),
        actions: const [],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => Navigator.push(
          context,
          MaterialPageRoute(builder: (_) => const _AddListingFlow()),
        ),
        icon: const Icon(Icons.add_rounded),
        label: Text(context.t('add_medicine')),
      ),
      body: mine.isEmpty
          ? EmptyState(
              icon: Icons.volunteer_activism_rounded,
              title: context.t('no_listings'),
              subtitle: context.t('home_donate_sub'),
            )
          : RefreshIndicator(
              onRefresh: () => app.refresh(),
              child: ListView.separated(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
              itemCount: mine.length,
              separatorBuilder: (_, _) => const SizedBox(height: 10),
              itemBuilder: (_, i) => ListingCard(
                listing: mine[i],
                showStatus: true,
                onTap: () => Navigator.push(
                  context,
                  MaterialPageRoute(
                      builder: (_) => ListingDetailScreen(listing: mine[i])),
                ),
              ),
            )),
    );
  }
}

class _AddListingFlow extends StatefulWidget {
  const _AddListingFlow();

  @override
  State<_AddListingFlow> createState() => _AddListingFlowState();
}

class _AddListingFlowState extends State<_AddListingFlow> {
  static const _maxBytes = 5 * 1024 * 1024; // FR-LST-02: max 5 MB each

  int _step = 0;
  final _form1 = GlobalKey<FormState>();
  final _form2 = GlobalKey<FormState>();

  // Step 1
  CatalogItem? _catalog;
  final _name = TextEditingController();
  final _ingredient = TextEditingController();
  final _strength = TextEditingController();
  String _dosage = kDosageForms.first;

  // Step 2
  final _qty = TextEditingController();
  final _batch = TextEditingController();
  final _area = TextEditingController();
  DateTime? _expiry;
  String _storage = kStorageConditions.first;
  String _pack = kPackStatuses.first;
  Governorate? _gov;
  Partner? _partner;
  String? _expiryError;

  // Step 3
  final List<Uint8List> _photos = [];
  String? _photoError;

  // Step 4
  bool _declared = false;
  String? _declError;
  bool _busy = false;

  @override
  void dispose() {
    for (final c in [_name, _ingredient, _strength, _qty, _batch, _area]) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    _gov = null;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final partners = context.app.partners;
    if (_partner == null && partners.isNotEmpty) {
      _partner = partners.first;
    }
  }

  bool get _rx => _catalog?.rx ?? false;

  void _pickCatalog(CatalogItem? c, bool isAr) {
    setState(() {
      _catalog = c;
      if (c != null) {
        _name.text = c.name(isAr);
        _ingredient.text = c.ingredient;
        _strength.text = c.strength;
        _dosage = c.form;
      }
    });
  }

  bool _validateStep() {
    switch (_step) {
      case 0:
        return _form1.currentState!.validate();
      case 1:
        final ok = _form2.currentState!.validate();
        String? err;
        if (_expiry == null) {
          err = context.t('err_expiry_missing');
        } else if (_expiry!.difference(DateTime.now()).inDays < kMinValidityDays) {
          // FR-LST-03: reject when remaining validity is under the minimum.
          err = context.t('err_expiry_short', {'d': '$kMinValidityDays'});
        }
        setState(() => _expiryError = err);
        return ok && err == null;
      case 2:
        final err = _photos.length < kMinPhotos
            ? context.t('err_photos', {'n': '$kMinPhotos'})
            : null;
        setState(() => _photoError = err);
        return err == null;
      default:
        return true;
    }
  }

  void _next() {
    if (!_validateStep()) return;
    setState(() => _step++);
  }

  Future<void> _addPhoto(ImageSource source) async {
    if (_photos.length >= kMaxPhotos) return;
    final x = await ImagePicker().pickImage(source: source, imageQuality: 75);
    if (x == null) return;
    final bytes = await x.readAsBytes();
    if (!mounted) return;
    if (bytes.length > _maxBytes) {
      showMsg(context, context.t('photo_too_big'), error: true);
      return;
    }
    setState(() {
      _photos.add(bytes);
      _photoError = null;
    });
  }

  void _photoSheet() {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => Directionality(
        textDirection: ctx.app.direction,
        child: SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              ListTile(
                leading: const Icon(Icons.photo_camera_outlined),
                title: const Text('Camera / الكاميرا'),
                onTap: () {
                  Navigator.pop(ctx);
                  _addPhoto(ImageSource.camera);
                },
              ),
              ListTile(
                leading: const Icon(Icons.photo_library_outlined),
                title: const Text('Gallery / المعرض'),
                onTap: () {
                  Navigator.pop(ctx);
                  _addPhoto(ImageSource.gallery);
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _submit() async {
    if (_busy) return;
    if (!_declared) {
      setState(() => _declError = context.t('err_declaration'));
      return;
    }
    final app = context.app;
    final nameText = _name.text.trim();
    setState(() => _busy = true);
    final err = await app.addListing(
      catalogId: _catalog?.id,
      nameEn: _catalog?.nameEn ?? nameText,
      nameAr: _catalog?.nameAr ?? nameText,
      ingredient: _ingredient.text.trim().isEmpty ? '-' : _ingredient.text.trim(),
      strength: _strength.text.trim(),
      form: _dosage,
      quantity: int.parse(_qty.text),
      expiry: _expiry!,
      batch: _batch.text.trim().isEmpty ? null : _batch.text.trim(),
      storage: _storage,
      pack: _pack,
      gov: _gov!,
      area: _area.text.trim(),
      partner: _partner ?? app.partners.first,
      images: List.of(_photos),
      rx: _rx,
    );
    if (!mounted) return;
    setState(() => _busy = false);
    if (err != null) {
      showMsg(context, context.t(err), error: true);
      return;
    }
    await showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        icon: const Icon(Icons.check_circle_rounded, color: AppColors.success, size: 48),
        title: Text(ctx.t('listing_submitted')),
        content: Text(ctx.t('listing_submitted_body')),
        actions: [
          FilledButton(
            style: FilledButton.styleFrom(minimumSize: const Size(120, 44)),
            onPressed: () => Navigator.pop(ctx),
            child: Text(ctx.t('close')),
          ),
        ],
      ),
    );
    if (mounted) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final titles = [
      context.t('step_medicine'),
      context.t('step_details'),
      context.t('step_photos'),
      context.t('step_confirm'),
    ];
    return PopScope(
      canPop: _step == 0,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) setState(() => _step--);
      },
      child: Scaffold(
        appBar: AppBar(
          title: Text(context.t('add_medicine')),
          leading: IconButton(
            icon: const Icon(Icons.close_rounded),
            onPressed: () => Navigator.pop(context),
          ),
        ),
        body: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 4),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  LinearProgressIndicator(
                    value: (_step + 1) / 4,
                    minHeight: 6,
                    borderRadius: BorderRadius.circular(6),
                    color: AppColors.primary,
                    backgroundColor: AppColors.primaryLight,
                  ),
                  const SizedBox(height: 8),
                  Text(
                    '${context.t('step_n_of', {'n': '${_step + 1}', 't': '4'})} - ${titles[_step]}',
                    style: const TextStyle(color: AppColors.muted, fontWeight: FontWeight.w600),
                  ),
                ],
              ),
            ),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.all(20),
                children: [
                  if (_step == 0) _stepMedicine(context),
                  if (_step == 1) _stepDetails(context),
                  if (_step == 2) _stepPhotos(context),
                  if (_step == 3) _stepConfirm(context),
                ],
              ),
            ),
            SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
                child: Row(
                  children: [
                    if (_step > 0) ...[
                      Expanded(
                        child: OutlinedButton(
                          onPressed: () => setState(() => _step--),
                          child: Text(context.t('back')),
                        ),
                      ),
                      const SizedBox(width: 12),
                    ],
                    Expanded(
                      flex: 2,
                      child: FilledButton(
                        onPressed: _busy ? null : (_step == 3 ? _submit : _next),
                        child: Text(_busy
                            ? context.t('loading')
                            : _step == 3
                                ? context.t('submit_listing')
                                : context.t('next')),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  // ------------------------------------------------------------------ step 1
  Widget _stepMedicine(BuildContext context) {
    final isAr = context.isAr;
    return Form(
      key: _form1,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          DropdownButtonFormField<CatalogItem>(
            initialValue: _catalog != null && context.app.catalog.contains(_catalog) ? _catalog : null,
            isExpanded: true,
            decoration: InputDecoration(labelText: context.t('pick_from_catalog')),
            items: [
              for (final c in context.app.catalog)
                DropdownMenuItem(
                  value: c,
                  child: Text('${c.name(isAr)} - ${c.strength}',
                      overflow: TextOverflow.ellipsis),
                ),
            ],
            onChanged: (c) => _pickCatalog(c, isAr),
          ),
          const SizedBox(height: 8),
          Center(
            child: Text(context.t('or_free_text'),
                style: const TextStyle(color: AppColors.muted)),
          ),
          const SizedBox(height: 8),
          TextFormField(
            controller: _name,
            onChanged: (_) {
              if (_catalog != null && _name.text != _catalog!.name(isAr)) {
                setState(() => _catalog = null);
              }
            },
            decoration: InputDecoration(labelText: context.t('medicine_name')),
            validator: (v) {
              final s = (v ?? '').trim();
              if (s.length < 2) return context.t('required');
              // FR-LST-04: restricted medicines cannot be published.
              if (isRestrictedName(s) || isRestrictedName(_ingredient.text)) {
                return context.t('err_restricted');
              }
              return null;
            },
          ),
          const SizedBox(height: 14),
          TextFormField(
            controller: _ingredient,
            decoration: InputDecoration(
                labelText:
                    '${context.t('active_ingredient')} (${context.t('optional')})'),
            validator: (v) => isRestrictedName(v ?? '')
                ? context.t('err_restricted')
                : null,
          ),
          const SizedBox(height: 14),
          TextFormField(
            controller: _strength,
            decoration: InputDecoration(
              labelText: context.t('strength'),
              hintText: context.t('strength_hint'),
            ),
            validator: (v) =>
                (v == null || v.trim().isEmpty) ? context.t('required') : null,
          ),
          const SizedBox(height: 14),
          DropdownButtonFormField<String>(
            initialValue: _dosage,
            decoration: InputDecoration(labelText: context.t('dosage_form')),
            items: [
              for (final f in kDosageForms)
                DropdownMenuItem(value: f, child: Text(context.t('form_$f'))),
            ],
            onChanged: (v) => setState(() => _dosage = v!),
          ),
          if (_rx) ...[
            const SizedBox(height: 14),
            InfoBanner(text: context.t('rx_required_badge'), color: AppColors.info),
          ],
        ],
      ),
    );
  }

  // ------------------------------------------------------------------ step 2
  Widget _stepDetails(BuildContext context) {
    final isAr = context.isAr;
    return Form(
      key: _form2,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TextFormField(
            controller: _qty,
            keyboardType: TextInputType.number,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            decoration: InputDecoration(labelText: context.t('quantity')),
            validator: (v) {
              final n = int.tryParse(v ?? '');
              return (n == null || n < 1 || n > 999) ? context.t('err_quantity') : null;
            },
          ),
          const SizedBox(height: 14),
          InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: () async {
              final d = await pickDate(
                  context, _expiry ?? DateTime.now().add(const Duration(days: 180)));
              if (d != null) {
                setState(() {
                  _expiry = d;
                  _expiryError = null;
                });
              }
            },
            child: InputDecorator(
              decoration: InputDecoration(
                labelText: context.t('expiry_date'),
                errorText: _expiryError,
                suffixIcon: const Icon(Icons.calendar_month_rounded),
              ),
              child: Text(
                _expiry == null ? ' ' : formatDate(_expiry!),
                style: const TextStyle(fontSize: 16),
              ),
            ),
          ),
          const SizedBox(height: 14),
          TextFormField(
            controller: _batch,
            decoration: InputDecoration(
                labelText: '${context.t('batch_number')} (${context.t('optional')})'),
          ),
          const SizedBox(height: 14),
          DropdownButtonFormField<String>(
            initialValue: _storage,
            decoration: InputDecoration(labelText: context.t('storage_condition')),
            items: [
              for (final s in kStorageConditions)
                DropdownMenuItem(value: s, child: Text(context.t(s))),
            ],
            onChanged: (v) => setState(() => _storage = v!),
          ),
          const SizedBox(height: 14),
          DropdownButtonFormField<String>(
            initialValue: _pack,
            decoration: InputDecoration(labelText: context.t('packaging_status')),
            items: [
              for (final s in kPackStatuses)
                DropdownMenuItem(value: s, child: Text(context.t(s))),
            ],
            onChanged: (v) => setState(() => _pack = v!),
          ),
          const SizedBox(height: 14),
          DropdownButtonFormField<Governorate>(
            initialValue: _gov != null && context.app.governorates.contains(_gov) ? _gov : null,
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
            controller: _area,
            decoration: InputDecoration(labelText: context.t('pickup_area')),
            validator: (v) =>
                (v == null || v.trim().isEmpty) ? context.t('required') : null,
          ),
          const SizedBox(height: 14),
          DropdownButtonFormField<Partner>(
            initialValue: _partner != null && context.app.partners.contains(_partner) ? _partner : null,
            isExpanded: true,
            decoration: InputDecoration(labelText: context.t('drop_partner')),
            items: [
              for (final p in context.app.partners)
                DropdownMenuItem(
                    value: p,
                    child: Text(p.name(isAr), overflow: TextOverflow.ellipsis)),
            ],
            onChanged: (p) => setState(() => _partner = p!),
          ),
        ],
      ),
    );
  }

  // ------------------------------------------------------------------ step 3
  Widget _stepPhotos(BuildContext context) {
    const hints = ['photo_front', 'photo_expiry', 'photo_seal'];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        InfoBanner(text: context.t('photo_requirements')),
        const SizedBox(height: 16),
        GridView.count(
          crossAxisCount: 3,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 10,
          crossAxisSpacing: 10,
          children: [
            for (var i = 0; i < _photos.length; i++)
              Stack(
                fit: StackFit.expand,
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(14),
                    child: Image.memory(_photos[i], fit: BoxFit.cover),
                  ),
                  PositionedDirectional(
                    top: 4,
                    end: 4,
                    child: InkWell(
                      onTap: () => setState(() => _photos.removeAt(i)),
                      child: const CircleAvatar(
                        radius: 12,
                        backgroundColor: Colors.black54,
                        child: Icon(Icons.close_rounded, size: 16, color: Colors.white),
                      ),
                    ),
                  ),
                  if (i < hints.length)
                    PositionedDirectional(
                      bottom: 0,
                      start: 0,
                      end: 0,
                      child: Container(
                        padding: const EdgeInsets.symmetric(vertical: 3),
                        decoration: const BoxDecoration(
                          color: Colors.black54,
                          borderRadius: BorderRadius.vertical(bottom: Radius.circular(14)),
                        ),
                        child: Text(
                          context.t(hints[i]),
                          textAlign: TextAlign.center,
                          style: const TextStyle(color: Colors.white, fontSize: 11),
                        ),
                      ),
                    ),
                ],
              ),
            if (_photos.length < kMaxPhotos)
              InkWell(
                borderRadius: BorderRadius.circular(14),
                onTap: _photoSheet,
                child: Container(
                  decoration: BoxDecoration(
                    color: AppColors.primaryLight,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: AppColors.primary),
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Icon(Icons.add_a_photo_outlined, color: AppColors.primary),
                      const SizedBox(height: 4),
                      Text(
                        _photos.length < hints.length
                            ? context.t(hints[_photos.length])
                            : context.t('add_photo'),
                        textAlign: TextAlign.center,
                        style: const TextStyle(color: AppColors.primary, fontSize: 11),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
        const SizedBox(height: 10),
        Text('${_photos.length}/$kMaxPhotos', style: const TextStyle(color: AppColors.muted)),
        if (_photoError != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(_photoError!, style: const TextStyle(color: AppColors.danger)),
          ),
      ],
    );
  }

  // ------------------------------------------------------------------ step 4
  Widget _stepConfirm(BuildContext context) {
    final isAr = context.isAr;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(context.t('review_summary'),
            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            child: Column(
              children: [
                InfoRow(context.t('medicine_name'), _name.text.trim()),
                InfoRow(context.t('strength'), _strength.text.trim()),
                InfoRow(context.t('dosage_form'), context.t('form_$_dosage')),
                InfoRow(context.t('quantity'), _qty.text),
                InfoRow(context.t('expiry_date'), _expiry == null ? '-' : formatDate(_expiry!)),
                InfoRow(context.t('storage'), context.t(_storage)),
                InfoRow(context.t('packaging'), context.t(_pack)),
                InfoRow(context.t('location'),
                    '${_area.text.trim()}, ${_gov?.label(isAr) ?? ''}'),
                InfoRow(context.t('partner'), (_partner ?? context.app.partners.first).name(isAr)),
                InfoRow(context.t('photos'), '${_photos.length}'),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Text(context.t('declaration_title'),
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          controlAffinity: ListTileControlAffinity.leading,
          value: _declared,
          onChanged: (v) => setState(() {
            _declared = v ?? false;
            _declError = null;
          }),
          title: Text(context.t('declaration_text'), style: const TextStyle(fontSize: 14)),
        ),
        if (_declError != null)
          Text(_declError!, style: const TextStyle(color: AppColors.danger)),
        const SizedBox(height: 8),
        const SafetyBanner(),
      ],
    );
  }
}

/// FR-LST-07: edit quantity / batch / replacement photos while Pending Review or Info Requested.
class EditListingScreen extends StatefulWidget {
  const EditListingScreen({super.key, required this.listing});
  final Listing listing;

  @override
  State<EditListingScreen> createState() => _EditListingScreenState();
}

class _EditListingScreenState extends State<EditListingScreen> {
  final _form = GlobalKey<FormState>();
  late final _qty = TextEditingController(text: '${widget.listing.quantity}');
  late final _batch = TextEditingController(text: widget.listing.batch ?? '');
  final List<Uint8List> _replacementPhotos = [];

  @override
  void dispose() {
    _qty.dispose();
    _batch.dispose();
    super.dispose();
  }

  bool _busy = false;

  Future<void> _pickReplacements() async {
    final files = await ImagePicker().pickMultiImage(imageQuality: 75);
    if (files.isEmpty || !mounted) return;
    final list = <Uint8List>[];
    for (final f in files.take(kMaxPhotos)) {
      list.add(await f.readAsBytes());
    }
    if (!mounted) return;
    setState(() {
      _replacementPhotos
        ..clear()
        ..addAll(list);
    });
  }

  Future<void> _save() async {
    if (_busy || !_form.currentState!.validate()) return;
    final app = context.app;
    setState(() => _busy = true);
    String? err = await app.updateListing(
      widget.listing,
      quantity: int.parse(_qty.text),
      batch: _batch.text.trim().isEmpty ? null : _batch.text.trim(),
    );
    if (err == null && _replacementPhotos.isNotEmpty) {
      err = await app.replaceListingImages(widget.listing, _replacementPhotos);
    }
    if (!mounted) return;
    setState(() => _busy = false);
    if (err != null) {
      showMsg(context, context.t(err), error: true);
      return;
    }
    showMsg(context, context.t('listing_updated'));
    Navigator.pop(context);
  }

  Future<void> _resubmit() async {
    if (_busy) return;
    setState(() => _busy = true);
    final err = await context.app.resubmitListing(widget.listing);
    if (!mounted) return;
    setState(() => _busy = false);
    if (err != null) {
      showMsg(context, context.t(err), error: true);
      return;
    }
    showMsg(context, context.t('listing_resubmitted'));
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.t('edit'))),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            TextFormField(
              controller: _qty,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              decoration: InputDecoration(labelText: context.t('quantity')),
              validator: (v) {
                final n = int.tryParse(v ?? '');
                return (n == null || n < 1 || n > 999) ? context.t('err_quantity') : null;
              },
            ),
            const SizedBox(height: 14),
            TextFormField(
              controller: _batch,
              decoration: InputDecoration(labelText: context.t('batch_number')),
            ),
            const SizedBox(height: 16),
            OutlinedButton.icon(
              onPressed: _busy ? null : _pickReplacements,
              icon: const Icon(Icons.photo_library_outlined),
              label: Text('${context.t('replace_photos')} (${_replacementPhotos.length})'),
            ),
            const SizedBox(height: 20),
            FilledButton(
                onPressed: _busy ? null : _save,
                child: Text(context.t(_busy ? 'loading' : 'save'))),
            if (widget.listing.status == ListingStatus.infoRequested) ...[
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: _busy ? null : _resubmit,
                icon: const Icon(Icons.send_rounded),
                label: Text(context.t('resubmit_listing')),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
