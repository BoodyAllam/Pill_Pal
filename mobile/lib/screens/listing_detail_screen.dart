import 'package:material_ui/material_ui.dart';

import '../core/app_state.dart';
import '../core/models.dart';
import '../core/theme.dart';
import '../core/utils.dart';
import '../widgets/common.dart';
import 'add_listing_screen.dart';
import 'report_screen.dart';
import 'request_form_screen.dart';

/// Shows one listing. Seekers see a request button, donors see manage actions.
class ListingDetailScreen extends StatelessWidget {
  const ListingDetailScreen({super.key, required this.listing});
  final Listing listing;

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final isAr = context.isAr;
    final l = listing;
    final days = l.daysLeft;

    return Scaffold(
      appBar: AppBar(
        title: Text(context.t('listing_details')),
        actions: [
          if (!l.mine)
            IconButton(
              tooltip: context.t('report'),
              icon: const Icon(Icons.flag_outlined),
              onPressed: () {
                if (!app.loggedIn) {
                  promptLogin(context);
                  return;
                }
                Navigator.push(
                  context,
                  MaterialPageRoute(
                      builder: (_) => ReportScreen(
                            target: l.name(isAr),
                            targetId: l.id,
                          )),
                );
              },
            ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          _PhotoStrip(listing: l),
          const SizedBox(height: 16),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Text(
                  '${l.name(isAr)} ${l.strength}',
                  style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800),
                ),
              ),
              if (l.mine) ListingStatusChip(l.status),
            ],
          ),
          const SizedBox(height: 4),
          Text(l.ingredient, style: const TextStyle(color: AppColors.muted, fontSize: 15)),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              StatusChip(
                label: context.t('valid_for', {'d': '$days'}),
                color: days < 120 ? AppColors.accent : AppColors.success,
              ),
              if (l.rxRequired)
                StatusChip(
                    label: context.t('rx_required_badge'), color: AppColors.info),
            ],
          ),
          if (l.mine && l.reviewNote != null) ...[
            const SizedBox(height: 16),
            InfoBanner(
              text: '${context.t('review_note')}: ${l.reviewNote}',
              color: l.status == ListingStatus.rejected
                  ? AppColors.danger
                  : AppColors.info,
            ),
          ],
          SectionTitle(context.t('listing_details')),
          Card(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              child: Column(
                children: [
                  InfoRow(context.t('dosage_form'), context.t('form_${l.form}'),
                      icon: Icons.medication_outlined),
                  InfoRow(context.t('quantity'), '${l.quantity}',
                      icon: Icons.inventory_2_outlined),
                  InfoRow(context.t('expiry_date'), formatDate(l.expiry),
                      icon: Icons.event_outlined),
                  if (l.batch != null && l.batch!.isNotEmpty)
                    InfoRow(context.t('batch_number'), l.batch!,
                        icon: Icons.tag_rounded),
                  InfoRow(context.t('storage'), context.t(l.storage),
                      icon: Icons.thermostat_rounded),
                  InfoRow(context.t('packaging'), context.t(l.pack),
                      icon: Icons.inventory_outlined),
                  InfoRow(
                    context.t('location'),
                    l.mine
                        ? '${l.area}, ${l.governorate.label(isAr)}'
                        : '${l.area}, ${l.governorate.label(isAr)} (~${formatDistance(l.distanceKm)} ${context.t('km')})',
                    icon: Icons.place_outlined,
                  ),
                ],
              ),
            ),
          ),
          if (!l.mine) ...[
            const SizedBox(height: 8),
            Text(context.t('privacy_location_note'),
                style: const TextStyle(color: AppColors.muted, fontSize: 12)),
          ],
          SectionTitle(context.t('nearest_partner')),
          _PartnerCard(partner: l.partner),
          const SizedBox(height: 20),
          if (!l.mine) ...[
            const SafetyBanner(),
            const SizedBox(height: 16),
            FilledButton.icon(
              icon: const Icon(Icons.send_rounded),
              onPressed: () {
                if (!app.loggedIn) {
                  promptLogin(context);
                  return;
                }
                Navigator.push(
                  context,
                  MaterialPageRoute(builder: (_) => RequestFormScreen(listing: l)),
                );
              },
              label: Text(context.t('request_medicine')),
            ),
          ] else ...[
            if (l.canEdit)
              OutlinedButton.icon(
                icon: const Icon(Icons.edit_outlined),
                onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute(builder: (_) => EditListingScreen(listing: l)),
                ),
                label: Text(context.t('edit')),
              ),
            if (l.status == ListingStatus.approved)
              InfoBanner(text: context.t('edit_after_review')),
            if (l.canWithdraw) ...[
              const SizedBox(height: 12),
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor: AppColors.danger,
                  side: const BorderSide(color: AppColors.danger),
                ),
                icon: const Icon(Icons.undo_rounded),
                onPressed: () async {
                  final ok = await confirmDialog(
                    context,
                    title: context.t('withdraw'),
                    body: context.t('withdraw_body'),
                    confirmLabel: context.t('withdraw'),
                    danger: true,
                  );
                  if (!ok || !context.mounted) return;
                  final err = await context.app.withdrawListing(l);
                  if (!context.mounted) return;
                  if (err != null) {
                    showMsg(context, context.t(err), error: true);
                    return;
                  }
                  Navigator.pop(context);
                },
                label: Text(context.t('withdraw')),
              ),
            ],
          ],
        ],
      ),
    );
  }
}

class _PhotoStrip extends StatelessWidget {
  const _PhotoStrip({required this.listing});
  final Listing listing;

  @override
  Widget build(BuildContext context) {
    if (!listing.hasPhotos) {
      return Container(
        height: 150,
        decoration: BoxDecoration(
          color: AppColors.primaryLight,
          borderRadius: BorderRadius.circular(14),
        ),
        child: const Center(
          child: Icon(Icons.medication_liquid_rounded,
              size: 64, color: AppColors.primary),
        ),
      );
    }
    return SizedBox(
      height: 150,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: listing.images.length + listing.imageUrls.length,
        separatorBuilder: (_, _) => const SizedBox(width: 8),
        itemBuilder: (_, i) => ClipRRect(
          borderRadius: BorderRadius.circular(14),
          child: i < listing.images.length
              ? Image.memory(listing.images[i], width: 150, height: 150, fit: BoxFit.cover)
              : Image.network(
                  listing.imageUrls[i - listing.images.length],
                  width: 150,
                  height: 150,
                  fit: BoxFit.cover,
                  errorBuilder: (_, _, _) => Container(
                    width: 150,
                    height: 150,
                    color: AppColors.primaryLight,
                    child: const Icon(Icons.broken_image_outlined,
                        color: AppColors.primary),
                  ),
                ),
        ),
      ),
    );
  }
}

class _PartnerCard extends StatelessWidget {
  const _PartnerCard({required this.partner});
  final Partner partner;

  @override
  Widget build(BuildContext context) {
    final isAr = context.isAr;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const CircleAvatar(
              backgroundColor: AppColors.primaryLight,
              child: Icon(Icons.local_pharmacy_rounded, color: AppColors.primary),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(partner.name(isAr),
                      style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                  const SizedBox(height: 4),
                  Text(partner.address(isAr),
                      style: const TextStyle(color: AppColors.muted, fontSize: 13)),
                  const SizedBox(height: 4),
                  Row(
                    children: [
                      const Icon(Icons.schedule_rounded, size: 15, color: AppColors.muted),
                      const SizedBox(width: 4),
                      Flexible(
                        child: Text('${context.t('working_hours')}: ${partner.hours}',
                            style: const TextStyle(color: AppColors.muted, fontSize: 13)),
                      ),
                    ],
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

/// Reusable partner card for other screens.
class PartnerCard extends StatelessWidget {
  const PartnerCard({super.key, required this.partner});
  final Partner partner;

  @override
  Widget build(BuildContext context) => _PartnerCard(partner: partner);
}
