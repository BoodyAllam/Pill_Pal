import 'package:material_ui/material_ui.dart';

import '../core/app_state.dart';
import '../core/data.dart';
import '../core/models.dart';
import '../core/theme.dart';
import '../core/utils.dart';
import '../widgets/common.dart';
import 'listing_detail_screen.dart';
import 'shell.dart';

enum _Sort { distance, expiry }

class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key});

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  final _q = TextEditingController();
  String _query = '';
  Governorate? _gov;
  double _radius = 50; // FR-SRC-02: 1 to 50 km
  int _minMonths = 0;
  String? _form;
  _Sort _sort = _Sort.distance; // FR-SRC-03: distance by default

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  bool get _hasFilters =>
      _gov != null || _radius < 50 || _minMonths > 0 || _form != null;

  /// Filters combine with AND logic (FR-SRC-02).
  List<Listing> _results(AppState app) {
    final isAr = app.isAr;
    final list = app.searchable.where((l) {
      if (!fuzzyMatch(_query, [l.nameEn, l.nameAr, l.ingredient, l.strength])) {
        return false;
      }
      if (_gov != null && l.governorate != _gov) return false;
      if (l.distanceKm > _radius) return false;
      if (_minMonths > 0 && l.daysLeft < _minMonths * 30) return false;
      if (_form != null && l.form != _form) return false;
      return true;
    }).toList();
    list.sort((a, b) => _sort == _Sort.distance
        ? a.distanceKm.compareTo(b.distanceKm)
        : a.expiry.compareTo(b.expiry));
    // isAr is only used so the list rebuilds on language change.
    assert(isAr || !isAr);
    return list;
  }

  Future<void> _openFilters() async {
    var gov = _gov;
    var radius = _radius;
    var months = _minMonths;
    var form = _form;
    final applied = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) {
          final isAr = ctx.isAr;
          return Directionality(
            textDirection: ctx.app.direction,
            child: Padding(
              padding: EdgeInsets.fromLTRB(
                  20, 0, 20, MediaQuery.of(ctx).viewInsets.bottom + 20),
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(ctx.t('filters'),
                        style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 16),
                    DropdownButtonFormField<Governorate?>(
                      initialValue: gov,
                      decoration: InputDecoration(labelText: ctx.t('governorate')),
                      items: [
                        DropdownMenuItem(
                            value: null, child: Text(ctx.t('all_governorates'))),
                        for (final g in ctx.app.governorates)
                          DropdownMenuItem(value: g, child: Text(g.label(isAr))),
                      ],
                      onChanged: (g) => setSheet(() => gov = g),
                    ),
                    const SizedBox(height: 16),
                    Text('${ctx.t('distance_radius')}: ${radius.round()} ${ctx.t('km')}',
                        style: const TextStyle(fontWeight: FontWeight.w600)),
                    Slider(
                      value: radius,
                      min: 1,
                      max: 50,
                      divisions: 49,
                      label: '${radius.round()} ${ctx.t('km')}',
                      onChanged: (v) => setSheet(() => radius = v),
                    ),
                    Text(ctx.t('min_validity'),
                        style: const TextStyle(fontWeight: FontWeight.w600)),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      children: [
                        for (final m in const [0, 3, 6, 12])
                          ChoiceChip(
                            label: Text(m == 0 ? ctx.t('any') : ctx.t('n_months', {'n': '$m'})),
                            selected: months == m,
                            onSelected: (_) => setSheet(() => months = m),
                          ),
                      ],
                    ),
                    const SizedBox(height: 16),
                    DropdownButtonFormField<String?>(
                      initialValue: form,
                      decoration: InputDecoration(labelText: ctx.t('dosage_form')),
                      items: [
                        DropdownMenuItem(value: null, child: Text(ctx.t('all_forms'))),
                        for (final f in kDosageForms)
                          DropdownMenuItem(value: f, child: Text(ctx.t('form_$f'))),
                      ],
                      onChanged: (f) => setSheet(() => form = f),
                    ),
                    const SizedBox(height: 20),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton(
                            onPressed: () => setSheet(() {
                              gov = null;
                              radius = 50;
                              months = 0;
                              form = null;
                            }),
                            child: Text(ctx.t('reset')),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: FilledButton(
                            onPressed: () => Navigator.pop(ctx, true),
                            child: Text(ctx.t('apply')),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
    if (applied == true) {
      setState(() {
        _gov = gov;
        _radius = radius;
        _minMonths = months;
        _form = form;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final results = _results(app);
    return Scaffold(
      appBar: AppBar(
        title: Text(context.t('nav_find')),
        actions: const [NotificationBell()],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _q,
                    textInputAction: TextInputAction.search,
                    onChanged: (v) => setState(() => _query = v),
                    onSubmitted: app.rememberSearch,
                    decoration: InputDecoration(
                      hintText: context.t('search_hint'),
                      prefixIcon: const Icon(Icons.search_rounded),
                      suffixIcon: _query.isEmpty
                          ? null
                          : IconButton(
                              icon: const Icon(Icons.close_rounded),
                              onPressed: () => setState(() {
                                _q.clear();
                                _query = '';
                              }),
                            ),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Badge(
                  isLabelVisible: _hasFilters,
                  smallSize: 10,
                  child: IconButton.filledTonal(
                    tooltip: context.t('filters'),
                    onPressed: _openFilters,
                    icon: const Icon(Icons.tune_rounded),
                  ),
                ),
              ],
            ),
          ),
          if (_query.isEmpty && app.recentSearches.isNotEmpty)
            SizedBox(
              height: 40,
              child: ListView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                children: [
                  for (final s in app.recentSearches)
                    Padding(
                      padding: const EdgeInsetsDirectional.only(end: 8),
                      child: ActionChip(
                        avatar: const Icon(Icons.history_rounded, size: 16),
                        label: Text(s),
                        onPressed: () => setState(() {
                          _q.text = s;
                          _query = s;
                        }),
                      ),
                    ),
                ],
              ),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
            child: Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              runSpacing: 6,
              children: [
                Text(context.t('n_results', {'n': '${results.length}'}),
                    style: const TextStyle(color: AppColors.muted)),
                SegmentedButton<_Sort>(
                  showSelectedIcon: false,
                  style: const ButtonStyle(
                    visualDensity: VisualDensity.compact,
                    textStyle: WidgetStatePropertyAll(TextStyle(fontSize: 12)),
                  ),
                  segments: [
                    ButtonSegment(
                        value: _Sort.distance, label: Text(context.t('sort_distance'))),
                    ButtonSegment(
                        value: _Sort.expiry, label: Text(context.t('sort_expiry'))),
                  ],
                  selected: {_sort},
                  onSelectionChanged: (s) => setState(() => _sort = s.first),
                ),
              ],
            ),
          ),
          Expanded(
            child: results.isEmpty
                ? EmptyState(
                    icon: Icons.search_off_rounded,
                    title: context.t('no_results'),
                    subtitle: context.t('no_results_sub'),
                  )
                : ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 4, 16, 20),
                    itemCount: results.length + 1,
                    separatorBuilder: (_, _) => const SizedBox(height: 10),
                    itemBuilder: (context, i) {
                      if (i == results.length) {
                        return Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Text(
                            context.t('privacy_location_note'),
                            textAlign: TextAlign.center,
                            style: const TextStyle(color: AppColors.muted, fontSize: 12),
                          ),
                        );
                      }
                      final l = results[i];
                      return ListingCard(
                        listing: l,
                        onTap: () {
                          app.rememberSearch(_query);
                          Navigator.push(
                            context,
                            MaterialPageRoute(
                                builder: (_) => ListingDetailScreen(listing: l)),
                          );
                        },
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}
