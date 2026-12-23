import { newId } from '../util.js';
import { notFound } from '../errors.js';

/**
 * Notification templates (AR/EN). The record stores template + params; text is rendered when read,
 * so templates can change without a data migration.
 */
const T = {
  welcome: () => ['Welcome to PillPal! Your account is active.', 'مرحباً بك في بيلبال! حسابك مفعّل.'],
  safety_reminder: () => [
    'Safety reminder: PillPal is not a substitute for a physician or pharmacist.',
    'تذكير: بيلبال ليس بديلاً عن الطبيب أو الصيدلي.',
  ],
  listing_submitted: (p) => [
    `Your listing "${p.nameEn}" was submitted and is pending review.`,
    `تم إرسال إعلانك "${p.nameAr}" وهو قيد المراجعة.`,
  ],
  listing_approved: (p) => [
    `Your listing "${p.nameEn}" was approved and is now visible.`,
    `تمت الموافقة على إعلانك "${p.nameAr}" وأصبح ظاهراً للجميع.`,
  ],
  listing_rejected: (p) => [
    `Your listing "${p.nameEn}" was rejected. ${p.note ?? ''}`.trim(),
    `تم رفض إعلانك "${p.nameAr}". ${p.note ?? ''}`.trim(),
  ],
  listing_info_requested: (p) => [
    `More information is needed for "${p.nameEn}": ${p.note ?? ''}`.trim(),
    `مطلوب معلومات إضافية عن "${p.nameAr}": ${p.note ?? ''}`.trim(),
  ],
  listing_withdrawn: (p) => [`Listing "${p.nameEn}" was withdrawn.`, `تم سحب الإعلان "${p.nameAr}".`],
  listing_unpublished: (p) => [
    `Listing "${p.nameEn}" was unpublished because it no longer meets the minimum validity.`,
    `تم إيقاف نشر الإعلان "${p.nameAr}" لأن صلاحيته أقل من الحد الأدنى.`,
  ],
  request_submitted: (p) => [
    `Request for "${p.nameEn}" submitted. The donor has ${p.hours} hours to respond.`,
    `تم إرسال طلبك لـ "${p.nameAr}". أمام المتبرع ${p.hours} ساعة للرد.`,
  ],
  request_received: (p) => [
    `New request received for your listing "${p.nameEn}". Please respond within ${p.hours} hours.`,
    `وصلك طلب جديد على إعلانك "${p.nameAr}". يرجى الرد خلال ${p.hours} ساعة.`,
  ],
  request_accepted_donor: (p) => [
    `You accepted a request for "${p.nameEn}". Drop it at ${p.partnerEn} within ${p.days} days.`,
    `قبلت طلباً على "${p.nameAr}". سلّمه في ${p.partnerAr} خلال ${p.days} أيام.`,
  ],
  request_accepted_seeker: (p) => [
    `Donor accepted your request for "${p.nameEn}".`,
    `قَبِل المتبرع طلبك على "${p.nameAr}".`,
  ],
  request_declined_donor: (p) => [`You declined a request for "${p.nameEn}".`, `رفضت طلباً على "${p.nameAr}".`],
  request_declined_seeker: (p) => [
    `Your request for "${p.nameEn}" was declined.`,
    `تم رفض طلبك على "${p.nameAr}".`,
  ],
  request_expired: (p) => [
    `The request for "${p.nameEn}" expired without a response.`,
    `انتهت مهلة الطلب على "${p.nameAr}" دون رد.`,
  ],
  request_cancelled: (p) => [`Request for "${p.nameEn}" was cancelled.`, `تم إلغاء الطلب على "${p.nameAr}".`],
  ready_for_collection: (p) => [
    `"${p.nameEn}" is ready for collection at ${p.partnerEn}.`,
    `"${p.nameAr}" جاهز للاستلام من ${p.partnerAr}.`,
  ],
  handover_completed: (p) => [
    `Handover of "${p.nameEn}" completed. Thank you!`,
    `تم تسليم "${p.nameAr}" بنجاح. شكراً لك!`,
  ],
  inspection_rejected: (p) => [
    `"${p.nameEn}" did not pass the partner inspection and cannot be handed over.`,
    `"${p.nameAr}" لم يجتز فحص الشريك ولا يمكن تسليمه.`,
  ],
  handover_disposition: (p) => [
    `Uncollected "${p.nameEn}" was marked as ${p.dispositionLabel}.`,
    `تم تسجيل مصير الدواء غير المستلم "${p.nameAr}": ${p.dispositionLabelAr}.`,
  ],
  account_status_changed: (p) => [
    `Your account status was updated to ${p.status}.${p.reason ? ` Reason: ${p.reason}` : ''}`,
    `تم تحديث حالة حسابك إلى ${p.status}.${p.reason ? ` السبب: ${p.reason}` : ''}`,
  ],
  report_received: () => ['Your report was sent to the moderation queue.', 'تم إرسال بلاغك إلى قائمة المراجعة.'],
  report_resolved: (p) => [
    `Your report was marked ${p.status}. ${p.note ?? ''}`.trim(),
    `تم التعامل مع بلاغك (${p.status}). ${p.note ?? ''}`.trim(),
  ],
};

/** Mandatory (safety / legal) messages ignore the user's channel preferences (FR-NTF-03). */
export async function notify(ctx, userId, template, params = {}, { mandatory = false } = {}) {
  if (!userId) return null;
  const prefs = (await ctx.repo.getPrefs(userId)) ?? { push: true, sms: true, email: false };
  const channels = ['in_app'];
  if (mandatory || prefs.push) channels.push('push');
  if (mandatory || prefs.sms) channels.push('sms');
  if (prefs.email) channels.push('email');
  const rec = await ctx.repo.insertNotification({
    id: newId(),
    userId,
    template,
    params,
    mandatory,
    channels,
    readAt: null,
    createdAt: ctx.clock.iso(),
  });

  const [en, ar] = (T[template] ?? (() => [template, template]))(params ?? {});
  let user = null;
  const getUserOnce = async () => {
    if (!user) user = await ctx.repo.getUser(userId);
    return user;
  };

  if (channels.includes('push') && ctx.push) {
    try {
      const devices = await ctx.repo.listDevices(userId);
      if (devices.length) {
        const u = await getUserOnce();
        const body = u?.language === 'ar' ? ar : en;
        for (const d of devices) {
          const res = await ctx.push.send({
            token: d.token,
            platform: d.platform,
            title: 'PillPal',
            body,
            data: { template, notificationId: rec.id },
          });
          if (res?.unregistered) await ctx.repo.removeDevice(userId, d.token);
        }
      }
    } catch (err) {
      console.error('[push]', err?.message ?? 'Push delivery failed');
    }
  }

  if (channels.includes('email') && ctx.email) {
    try {
      const u = await getUserOnce();
      if (u?.email) {
        const text = u.language === 'ar' ? ar : en;
        await ctx.email.send({ to: u.email, subject: 'PillPal Notification', text });
      }
    } catch (err) {
      console.error('[email]', err?.message ?? 'Email delivery failed');
    }
  }

  return rec;
}

export const listingParams = (l, extra = {}) => ({ nameEn: l.nameEn, nameAr: l.nameAr, ...extra });

export function serializeNotification(n) {
  const [en, ar] = (T[n.template] ?? (() => [n.template, n.template]))(n.params ?? {});
  return { id: n.id, en, ar, template: n.template, mandatory: n.mandatory, read: !!n.readAt, createdAt: n.createdAt };
}

export async function listNotifications(ctx, user, { unreadOnly = false } = {}) {
  const items = await ctx.repo.listNotifications(user.id, { unreadOnly, limit: 100 });
  return items.map(serializeNotification);
}

export async function markRead(ctx, user, id) {
  const n = await ctx.repo.getNotification(id);
  if (!n || n.userId !== user.id) throw notFound();
  const updated = n.readAt ? n : await ctx.repo.updateNotification(id, { readAt: ctx.clock.iso() });
  return serializeNotification(updated);
}

export async function markAllRead(ctx, user) {
  await ctx.repo.markAllNotificationsRead(user.id, ctx.clock.iso());
}
