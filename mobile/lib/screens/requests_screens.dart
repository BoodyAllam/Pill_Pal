import 'package:material_ui/material_ui.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../core/app_state.dart';
import '../core/models.dart';
import '../core/theme.dart';
import '../core/utils.dart';
import '../widgets/common.dart';
import 'listing_detail_screen.dart';
import 'shell.dart';

/// Requests tab: what I requested (seeker) and requests on my listings (donor).
class RequestsScreen extends StatelessWidget {
  const RequestsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    return DefaultTabController(
      length: 2,
      child: Scaffold(
        appBar: AppBar(
          title: Text(context.t('my_requests')),
          actions: const [NotificationBell()],
          bottom: TabBar(
            tabs: [
              Tab(text: context.t('tab_i_requested')),
              Tab(
                child: Badge(
                  isLabelVisible: app.pendingIncomingCount > 0,
                  label: Text('${app.pendingIncomingCount}'),
                  offset: const Offset(10, -6),
                  child: Text(context.t('tab_for_my_listings')),
                ),
              ),
            ],
          ),
        ),
        body: TabBarView(
          children: [
            _RequestList(requests: app.outgoing),
            _RequestList(requests: app.incoming),
          ],
        ),
      ),
    );
  }
}

class _RequestList extends StatelessWidget {
  const _RequestList({required this.requests});
  final List<MedRequest> requests;

  @override
  Widget build(BuildContext context) {
    if (requests.isEmpty) {
      return EmptyState(
        icon: Icons.inbox_outlined,
        title: context.t('no_requests'),
      );
    }
    final isAr = context.isAr;
    return RefreshIndicator(
      onRefresh: () => context.app.refresh(),
      child: ListView.separated(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.all(16),
      itemCount: requests.length,
      separatorBuilder: (_, _) => const SizedBox(height: 10),
      itemBuilder: (_, i) {
        final r = requests[i];
        return Card(
          child: InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: () => Navigator.push(
              context,
              MaterialPageRoute(builder: (_) => RequestDetailScreen(request: r)),
            ),
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          '${r.listing.name(isAr)} ${r.listing.strength}',
                          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16),
                        ),
                      ),
                      RequestStatusChip(r.status),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    '${context.t('qty')}: ${r.quantity}  -  ${r.partner.name(isAr)}',
                    style: const TextStyle(color: AppColors.muted, fontSize: 13),
                  ),
                  if (r.incoming && r.status == RequestStatus.submitted) ...[
                    const SizedBox(height: 6),
                    Text(
                      context.t('respond_within', {'d': formatDateTime(r.respondBy)}),
                      style: const TextStyle(color: AppColors.accent, fontSize: 13),
                    ),
                  ],
                ],
              ),
            ),
          ),
        );
      },
    ),
    );
  }
}

// ==================================================================== Detail
class RequestDetailScreen extends StatefulWidget {
  const RequestDetailScreen({super.key, required this.request});
  final MedRequest request;

  @override
  State<RequestDetailScreen> createState() => _RequestDetailScreenState();
}

class _RequestDetailScreenState extends State<RequestDetailScreen> {
  bool _busy = false;

  /// Runs a server action once at a time and reports failures.
  Future<void> _act(Future<String?> Function() action, String okKey) async {
    if (_busy) return;
    setState(() => _busy = true);
    final err = await action();
    if (!mounted) return;
    setState(() => _busy = false);
    if (err != null) {
      showMsg(context, context.t(err), error: true);
      return;
    }
    showMsg(context, context.t(okKey));
    Navigator.pop(context);
  }

  Future<void> _openListing(MedRequest r) async {
    final full = await context.app.fetchListing(r.listing.id);
    if (!mounted) return;
    Navigator.push(
      context,
      MaterialPageRoute(
          builder: (_) => ListingDetailScreen(listing: full ?? r.listing)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final isAr = context.isAr;
    // The API reloads requests as new objects, so always show the latest one.
    final r = app.requests.firstWhere((x) => x.id == widget.request.id,
        orElse: () => widget.request);
    final l = r.listing;

    return Scaffold(
      appBar: AppBar(title: Text(context.t('request_details'))),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Row(
            children: [
              Expanded(
                child: Text('${l.name(isAr)} ${l.strength}',
                    style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
              ),
              RequestStatusChip(r.status),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            '${context.t('qty')}: ${r.quantity}',
            style: const TextStyle(color: AppColors.muted),
          ),
          SectionTitle(context.t('timeline')),
          _Timeline(request: r),
          if (r.incoming && r.status == RequestStatus.submitted) ...[
            const SizedBox(height: 16),
            InfoBanner(
              text: context.t('respond_within', {'d': formatDateTime(r.respondBy)}),
              color: AppColors.accent,
              icon: Icons.timer_outlined,
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.danger,
                      side: const BorderSide(color: AppColors.danger),
                    ),
                    onPressed: _busy
                        ? null
                        : () => _act(
                            () => app.respondToRequest(r, accept: false),
                            'request_declined_msg'),
                    child: Text(context.t('decline')),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: FilledButton(
                    onPressed: _busy
                        ? null
                        : () => _act(
                            () => app.respondToRequest(r, accept: true),
                            'request_accepted_msg'),
                    child: Text(context.t('accept')),
                  ),
                ),
              ],
            ),
          ],
          SectionTitle(context.t('partner')),
          PartnerCard(partner: r.partner),
          if (r.isActive && r.status != RequestStatus.submitted && r.code != null) ...[
            SectionTitle(r.incoming ? context.t('dropoff_code') : context.t('collection_qr')),
            _CodeCard(request: r),
          ] else if (!r.incoming &&
              r.isActive &&
              (r.status == RequestStatus.submitted || r.code == null)) ...[
            const SizedBox(height: 16),
            InfoBanner(text: context.t('code_not_yet')),
          ],
          const SizedBox(height: 16),
          if (!r.incoming) const SafetyBanner(),
          if (r.cancelReason != null) ...[
            const SizedBox(height: 12),
            InfoRow(context.t('cancel_reason'), context.t(r.cancelReason!)),
          ],
          const SizedBox(height: 16),
          OutlinedButton(
            onPressed: () => _openListing(r),
            child: Text(context.t('listing_details')),
          ),
          // The server only allows cancelling before the partner has the
          // medicine; the offline demo keeps allowing it while active.
          if (app.useApi ? r.canCancel : r.isActive) ...[
            const SizedBox(height: 12),
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.danger,
                side: const BorderSide(color: AppColors.danger),
              ),
              icon: const Icon(Icons.cancel_outlined),
              onPressed: _busy ? null : () => _cancel(context, r),
              label: Text(context.t('cancel_request')),
            ),
          ],
        ],
      ),
    );
  }

  /// FR-REQ-06: both parties can cancel before handover, with a reason.
  Future<void> _cancel(BuildContext context, MedRequest r) async {
    const reasons = [
      'reason_changed_mind',
      'reason_found_other',
      'reason_cant_reach',
      'reason_other',
    ];
    final reason = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => Directionality(
        textDirection: ctx.app.direction,
        child: SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsets.all(8),
                child: Text(ctx.t('cancel_reason'),
                    style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
              ),
              for (final k in reasons)
                ListTile(title: Text(ctx.t(k)), onTap: () => Navigator.pop(ctx, k)),
            ],
          ),
        ),
      ),
    );
    if (reason == null || !context.mounted) return;
    await _act(() => context.app.cancelRequest(r, reason), 'request_cancelled_msg');
  }
}

/// Visual progress for the request lifecycle (SRS 4.1).
class _Timeline extends StatelessWidget {
  const _Timeline({required this.request});
  final MedRequest request;

  static const _steps = [
    RequestStatus.submitted,
    RequestStatus.awaitingDropoff,
    RequestStatus.readyForCollection,
    RequestStatus.completed,
  ];

  @override
  Widget build(BuildContext context) {
    final r = request;
    final terminal = !r.isActive && r.status != RequestStatus.completed;
    final current = r.status == RequestStatus.accepted
        ? 1
        : _steps.indexOf(r.status).clamp(0, 3);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            for (var i = 0; i < _steps.length; i++)
              Row(
                children: [
                  Icon(
                    terminal
                        ? Icons.radio_button_unchecked
                        : i <= current
                            ? Icons.check_circle_rounded
                            : Icons.radio_button_unchecked,
                    color: terminal
                        ? AppColors.border
                        : i <= current
                            ? AppColors.success
                            : AppColors.border,
                  ),
                  const SizedBox(width: 12),
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 10),
                    child: Text(
                      context.t(requestStatusKey(_steps[i])),
                      style: TextStyle(
                        fontWeight: i == current && !terminal ? FontWeight.w800 : FontWeight.w500,
                        color: i <= current && !terminal ? AppColors.text : AppColors.muted,
                      ),
                    ),
                  ),
                ],
              ),
            if (terminal)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: RequestStatusChip(r.status),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// FR-HND-01: drop-off code (donor) and collection QR (seeker), single use,
/// expire after 7 days.
class _CodeCard extends StatelessWidget {
  const _CodeCard({required this.request});
  final MedRequest request;

  @override
  Widget build(BuildContext context) {
    final r = request;
    // The API sends a signed QR payload; the offline demo builds its own.
    final data = r.qr ?? 'PILLPAL|${r.incoming ? 'DROP' : 'COLLECT'}|${r.id}|${r.code}';
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          children: [
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: AppColors.border),
              ),
              child: QrImageView(
                data: data,
                size: 180,
                backgroundColor: Colors.white,
              ),
            ),
            const SizedBox(height: 12),
            Text(
              r.code ?? '',
              textDirection: TextDirection.ltr,
              style: const TextStyle(
                fontSize: 30,
                letterSpacing: 6,
                fontWeight: FontWeight.w900,
                color: AppColors.primaryDark,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              r.incoming
                  ? context.t('dropoff_instructions')
                  : context.t('collect_instructions'),
              textAlign: TextAlign.center,
              style: const TextStyle(color: AppColors.muted, fontSize: 13, height: 1.4),
            ),
            const SizedBox(height: 8),
            Text(
              context.t('code_single_use', {'d': formatDate(r.codeExpiry)}),
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
            ),
          ],
        ),
      ),
    );
  }
}
