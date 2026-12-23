import { PortalApi } from './api.js';
import { tr } from './i18n.js';

const cfg = window.__PILLPAL_PORTAL_CONFIG__ ?? { apiBaseUrl: 'http://localhost:3000' };
const api = new PortalApi(cfg.apiBaseUrl);

const state = {
  isAr: false,
  tab: null,
  sidebarOpen: false,
  busy: false,
  // Cached views
  dashboard: null,
  queue: [],
  reviewHistory: [],
  worklist: [],
  handoverPreview: null,
  handoverKind: 'DROP',
  handoverInput: '',
  partnerProfile: null,
  users: [],
  userFilterRole: '',
  userFilterStatus: '',
  userFilterQ: '',
  partners: [],
  categories: [],
  catalog: [],
  governorates: [],
  restricted: [],
  reports: [],
  params: null,
  audit: [],
  auditAction: '',
  auditObjectId: '',
  rxObjectUrl: null,
};

const t = (k) => tr(k, state.isAr);

function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function toast(msg, error = false) {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast${error ? ' error' : ''}`;
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function badgeForStatus(status) {
  const s = String(status ?? '');
  if (['APPROVED', 'COMPLETED', 'ACTIVE', 'VERIFIED', 'RESOLVED', 'ACCEPTED'].includes(s)) return `<span class="badge badge-success">${esc(s)}</span>`;
  if (['PENDING_REVIEW', 'SUBMITTED', 'AWAITING_DROPOFF', 'READY_FOR_COLLECTION', 'INFO_REQUESTED', 'SUSPENDED', 'PENDING', 'OPEN'].includes(s)) return `<span class="badge badge-warn">${esc(s)}</span>`;
  if (['REJECTED', 'BLOCKED', 'EXPIRED', 'REJECTED_AT_INSPECTION', 'DISMISSED', 'INACTIVE'].includes(s)) return `<span class="badge badge-danger">${esc(s)}</span>`;
  return `<span class="badge badge-muted">${esc(s)}</span>`;
}

function tabsForRole(role) {
  switch (role) {
    case 'ADMIN':
      return [
        ['dashboard', 'nav_dashboard'],
        ['reviews', 'nav_reviews'],
        ['review_history', 'nav_review_history'],
        ['worklist', 'nav_worklist'],
        ['handover', 'nav_handover'],
        ['users', 'nav_users'],
        ['partners', 'nav_partners'],
        ['catalog', 'nav_catalog'],
        ['locations', 'nav_locations'],
        ['reports', 'nav_reports'],
        ['params', 'nav_params'],
        ['audit', 'nav_audit'],
      ];
    case 'REVIEWER':
      return [
        ['reviews', 'nav_reviews'],
        ['review_history', 'nav_review_history'],
      ];
    case 'PARTNER_STAFF':
      return [
        ['worklist', 'nav_worklist'],
        ['handover', 'nav_handover'],
        ['partner_profile', 'nav_partner_profile'],
      ];
    case 'AUDITOR':
      return [
        ['audit', 'nav_audit'],
        ['review_history', 'nav_review_history'],
      ];
    default:
      return [];
  }
}

api.onSessionExpired = () => {
  state.tab = null;
  toast('Session expired. Please sign in again.', true);
  render();
};

async function loadTabData(tab) {
  try {
    if (tab === 'dashboard') {
      state.dashboard = await api.get('/admin/dashboard');
    } else if (tab === 'reviews') {
      state.queue = await api.get('/reviews/queue');
    } else if (tab === 'review_history') {
      state.reviewHistory = await api.get('/reviews/history');
    } else if (tab === 'worklist') {
      state.worklist = await api.get('/handovers/worklist');
    } else if (tab === 'partner_profile') {
      state.partnerProfile = await api.get('/partner/profile');
    } else if (tab === 'users') {
      const q = new URLSearchParams();
      if (state.userFilterRole) q.set('role', state.userFilterRole);
      if (state.userFilterStatus) q.set('status', state.userFilterStatus);
      if (state.userFilterQ) q.set('q', state.userFilterQ);
      const qs = q.toString();
      const [users, partners, govs] = await Promise.all([
        api.get(`/admin/users${qs ? `?${qs}` : ''}`),
        api.get('/admin/partners'),
        api.get('/governorates'),
      ]);
      state.users = users;
      state.partners = partners;
      state.governorates = govs;
    } else if (tab === 'partners') {
      const [partners, govs] = await Promise.all([api.get('/admin/partners'), api.get('/governorates')]);
      state.partners = partners;
      state.governorates = govs;
    } else if (tab === 'catalog') {
      const [catalog, categories] = await Promise.all([api.get('/admin/catalog'), api.get('/admin/categories')]);
      state.catalog = catalog;
      state.categories = categories;
    } else if (tab === 'locations') {
      const [govs, restricted] = await Promise.all([api.get('/governorates'), api.get('/admin/restricted')]);
      state.governorates = govs;
      state.restricted = restricted;
    } else if (tab === 'reports') {
      state.reports = await api.get('/admin/reports');
    } else if (tab === 'params') {
      state.params = await api.get('/admin/params');
    } else if (tab === 'audit') {
      const q = new URLSearchParams({ limit: '100' });
      if (state.auditAction.trim()) q.set('action', state.auditAction.trim());
      if (state.auditObjectId.trim()) q.set('objectId', state.auditObjectId.trim());
      state.audit = await api.get(`/admin/audit?${q.toString()}`);
    }
  } catch (err) {
    toast(err.message || 'Load failed', true);
  }
}

async function selectTab(tab) {
  state.tab = tab;
  state.sidebarOpen = false;
  render();
  await loadTabData(tab);
  render();
}

function closeModal() {
  if (state.rxObjectUrl) {
    URL.revokeObjectURL(state.rxObjectUrl);
    state.rxObjectUrl = null;
  }
  document.getElementById('modal-root').innerHTML = '';
}

function openModal(html, onMount) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal-backdrop" id="modal-bg"><div class="modal">${html}</div></div>`;
  root.querySelector('#modal-bg').addEventListener('click', (e) => {
    if (e.target.id === 'modal-bg') closeModal();
  });
  onMount?.(root.querySelector('.modal'));
}

// ========================================================================= VIEWS

function renderLogin() {
  return `
    <div class="login-wrap">
      <div class="login-card">
        <div class="between" style="margin-bottom:18px;">
          <div class="brand-row">
            <div class="brand-mark">P</div>
            <div>
              <div style="font-weight:800;font-size:18px;">${esc(t('portal_title'))}</div>
              <div style="font-size:12px;color:var(--muted);">${esc(t('portal_sub'))}</div>
            </div>
          </div>
          <button class="btn btn-outline btn-sm" id="lang-btn">${state.isAr ? 'EN' : 'العربية'}</button>
        </div>
        <form id="login-form">
          <div class="field">
            <label>${esc(t('identifier'))}</label>
            <input id="login-id" name="identifier" placeholder="01555555555" required />
          </div>
          <div class="field">
            <label>${esc(t('password'))}</label>
            <input id="login-pw" name="password" type="password" placeholder="Password1" required />
          </div>
          <div id="login-err" style="color:var(--danger);font-size:13px;margin-bottom:10px;"></div>
          <button type="submit" class="btn btn-primary" style="width:100%;justify-content:center;" data-testid="login-submit">${esc(t('sign_in'))}</button>
        </form>
        <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border);">
          <div style="font-size:12px;color:var(--muted);margin-bottom:8px;">${esc(t('demo_quick'))}:</div>
          <div class="row">
            <button class="btn btn-outline btn-sm demo-fill" data-id="01555555555">Admin</button>
            <button class="btn btn-outline btn-sm demo-fill" data-id="01111111111">Reviewer</button>
            <button class="btn btn-outline btn-sm demo-fill" data-id="01222222222">Partner</button>
            <button class="btn btn-outline btn-sm demo-fill" data-id="01333333333">Auditor</button>
          </div>
          <div style="font-size:11.5px;color:var(--muted);margin-top:8px;">API: ${esc(cfg.apiBaseUrl)}</div>
        </div>
      </div>
    </div>
  `;
}

function renderDashboard() {
  const d = state.dashboard;
  if (!d) return `<div class="card">Loading dashboard...</div>`;
  const listingsRows = Object.entries(d.listingsByStatus ?? {}).map(([k, v]) => `<tr><td>${badgeForStatus(k)}</td><td><b>${v}</b></td></tr>`).join('');
  const reqRows = Object.entries(d.requestsByStatus ?? {}).map(([k, v]) => `<tr><td>${badgeForStatus(k)}</td><td><b>${v}</b></td></tr>`).join('');
  const obsRows = (d.observerMetrics?.recentTransitions ?? []).slice(0, 8).map((x) => `
    <tr><td>${esc(x.entityType)}</td><td><code>${esc(x.entityId)}</code></td><td>${esc(x.fromStatus ?? '-')} → ${badgeForStatus(x.toStatus)}</td><td>${esc(x.at)}</td></tr>
  `).join('');
  return `
    <div class="between" style="margin-bottom:12px;">
      <h2 style="margin:0;">${esc(t('nav_dashboard'))}</h2>
      <div class="row">
        <button class="btn btn-outline" id="btn-run-expiry" data-testid="run-expiry-btn">${esc(t('run_expiry'))}</button>
        <button class="btn btn-primary" id="btn-refresh">${esc(t('refresh'))}</button>
      </div>
    </div>
    <div class="grid">
      <div class="kpi"><div class="kpi-lbl">Active Users</div><div class="kpi-val" data-testid="kpi-users">${d.users}</div></div>
      <div class="kpi"><div class="kpi-lbl">Pending Review</div><div class="kpi-val">${d.listingsByStatus?.PENDING_REVIEW ?? 0}</div></div>
      <div class="kpi"><div class="kpi-lbl">Open Reports</div><div class="kpi-val">${d.openReports ?? 0}</div></div>
      <div class="kpi"><div class="kpi-lbl">Completed Handovers</div><div class="kpi-val">${d.completedHandovers ?? 0}</div></div>
    </div>
    <div class="grid">
      <div class="card"><h3 style="margin-top:0;">Listings by Status</h3><table>${listingsRows || '<tr><td>None</td></tr>'}</table></div>
      <div class="card"><h3 style="margin-top:0;">Requests by Status</h3><table>${reqRows || '<tr><td>None</td></tr>'}</table></div>
    </div>
    <div class="card">
      <h3 style="margin-top:0;">Observer Status Events (Live Bus)</h3>
      <div class="table-wrap"><table><thead><tr><th>Entity</th><th>ID</th><th>Transition</th><th>Time</th></tr></thead><tbody>${obsRows || '<tr><td colspan="4">No transitions captured yet in this server session.</td></tr>'}</tbody></table></div>
    </div>
  `;
}

function renderReviews() {
  const rows = state.queue.map((l) => `
    <div class="card" data-review-card="${esc(l.id)}">
      <div class="between">
        <div>
          <strong style="font-size:17px;">${esc(l.nameEn)} / ${esc(l.nameAr)}</strong>
          <div style="color:var(--muted);font-size:13px;">${esc(l.activeIngredient)} · ${esc(l.strength)} · ${esc(l.dosageForm)} · Qty: <b>${l.quantity}</b> · Exp: <b>${esc(l.expiryDate)}</b></div>
          <div style="color:var(--muted);font-size:12.5px;">Partner: ${esc(l.partner?.nameEn ?? '')} · Area: ${esc(l.area)} · Rx: ${l.rxRequired ? 'Yes' : 'No'}</div>
        </div>
        <div>
          ${l.slaBreached ? '<span class="badge badge-danger">SLA BREACHED</span>' : '<span class="badge badge-warn">PENDING_REVIEW</span>'}
        </div>
      </div>
      <div class="photo-strip">${(l.images ?? []).map((u) => `<img src="${esc(api.assetUrl(u))}" alt="listing photo" />`).join('')}</div>
      <div class="card" style="background:var(--surface);margin-top:10px;">
        <div style="font-weight:700;margin-bottom:6px;">5-Point Verification Checklist</div>
        ${[
          ['medicineIdentity', 'Medicine identity & strength match photos'],
          ['expiry', 'Expiry date clearly legible and meets minimum validity'],
          ['packagingIntegrity', 'Sealed packaging intact, no tampering'],
          ['storage', 'Storage condition acceptable for donation'],
          ['notRestricted', 'Not on restricted / controlled substance list'],
        ].map(([k, lbl]) => `
          <label class="check-row"><input type="checkbox" class="chk-${esc(l.id)}" data-key="${k}" /> <span>${esc(lbl)}</span></label>
        `).join('')}
        <div class="field" style="margin-top:8px;">
          <label>${esc(t('note'))}</label>
          <input id="rev-note-${esc(l.id)}" placeholder="Required for Reject or Request Info" />
        </div>
        <div class="row">
          <button class="btn btn-success rev-act" data-id="${esc(l.id)}" data-decision="APPROVE" data-testid="approve-${esc(l.id)}">${esc(t('approve'))}</button>
          <button class="btn btn-warn rev-act" data-id="${esc(l.id)}" data-decision="REQUEST_INFO">${esc(t('request_info'))}</button>
          <button class="btn btn-danger rev-act" data-id="${esc(l.id)}" data-decision="REJECT">${esc(t('reject'))}</button>
        </div>
      </div>
    </div>
  `).join('');
  return `
    <div class="between" style="margin-bottom:12px;">
      <h2 style="margin:0;">${esc(t('nav_reviews'))} (${state.queue.length})</h2>
      <button class="btn btn-primary" id="btn-refresh">${esc(t('refresh'))}</button>
    </div>
    ${rows || '<div class="card">No listings pending review.</div>'}
  `;
}

function renderReviewHistory() {
  const rows = state.reviewHistory.map((r) => `
    <tr>
      <td><code>${esc(r.listingId)}</code></td>
      <td>${esc(r.reviewerName)}</td>
      <td>${badgeForStatus(r.decision)}</td>
      <td>${Object.entries(r.checklist ?? {}).filter(([, v]) => v).map(([k]) => esc(k)).join(', ') || '-'}</td>
      <td>${esc(r.note ?? '-')}</td>
      <td>${esc(r.createdAt)}</td>
    </tr>
  `).join('');
  return `
    <div class="between" style="margin-bottom:12px;">
      <h2 style="margin:0;">${esc(t('nav_review_history'))}</h2>
      <button class="btn btn-primary" id="btn-refresh">${esc(t('refresh'))}</button>
    </div>
    <div class="card table-wrap">
      <table><thead><tr><th>Listing</th><th>Reviewer</th><th>Decision</th><th>Passed Checks</th><th>Note</th><th>Timestamp</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No reviews recorded.</td></tr>'}</tbody></table>
    </div>
  `;
}

function renderWorklist() {
  const rows = state.worklist.map((w) => `
    <tr>
      <td><code>${esc(w.requestId)}</code></td>
      <td><b>${esc(w.listing?.nameEn)}</b> ${esc(w.listing?.strength)}<div style="font-size:12px;color:var(--muted);">Exp: ${esc(w.listing?.expiryDate)} · Qty: ${w.quantity}</div></td>
      <td>${badgeForStatus(w.status)} ${w.needsDisposition ? '<span class="badge badge-danger">HOLD EXPIRED</span>' : ''}</td>
      <td>${w.rxRequired ? (w.prescriptionOnFile ? '<span class="badge badge-warn">Rx Uploaded</span>' : 'Rx Required') : 'OTC'}</td>
      <td>${esc(w.codesExpireAt ?? '-')}</td>
      <td class="row">
        ${w.status === 'READY_FOR_COLLECTION' ? `<button class="btn btn-warn btn-sm open-disp" data-id="${esc(w.requestId)}">${esc(t('disposition_btn'))}</button>` : ''}
        <button class="btn btn-outline btn-sm goto-handover" data-kind="${w.status === 'AWAITING_DROPOFF' ? 'DROP' : 'COLLECT'}">Open Desk</button>
      </td>
    </tr>
  `).join('');
  return `
    <div class="between" style="margin-bottom:12px;">
      <h2 style="margin:0;">${esc(t('nav_worklist'))} (${state.worklist.length})</h2>
      <button class="btn btn-primary" id="btn-refresh">${esc(t('refresh'))}</button>
    </div>
    <div class="card table-wrap">
      <table><thead><tr><th>Request</th><th>Medicine</th><th>Status</th><th>Rx</th><th>Codes Expire</th><th>Actions</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No active handovers for this partner.</td></tr>'}</tbody></table>
    </div>
  `;
}

function renderHandoverDesk() {
  const p = state.handoverPreview;
  return `
    <h2 style="margin-top:0;">${esc(t('nav_handover'))}</h2>
    <div class="card">
      <div class="row" style="margin-bottom:14px;">
        <button class="btn ${state.handoverKind === 'DROP' ? 'btn-primary' : 'btn-outline'} set-kind" data-kind="DROP">${esc(t('drop_tab'))}</button>
        <button class="btn ${state.handoverKind === 'COLLECT' ? 'btn-primary' : 'btn-outline'} set-kind" data-kind="COLLECT">${esc(t('collect_tab'))}</button>
      </div>
      <div class="field">
        <label>${esc(t('code_or_qr'))}</label>
        <div class="row">
          <input id="handover-code-input" value="${esc(state.handoverInput)}" placeholder="e.g. PL4N8R or PILLPAL|..." style="flex:1;" data-testid="handover-input" />
          <button class="btn btn-primary" id="btn-preview-handover" data-testid="preview-handover-btn">${esc(t('preview'))}</button>
        </div>
      </div>
      <div class="row">
        <label class="btn btn-outline btn-sm" style="margin:0;">
          ${esc(t('scan_qr_image'))}
          <input type="file" id="qr-file-input" accept="image/*" style="display:none;" />
        </label>
        <button class="btn btn-outline btn-sm" id="btn-camera-scan">${esc(t('scan_camera'))}</button>
      </div>
      <video id="qr-video" style="display:none;max-width:340px;margin-top:10px;border-radius:10px;" autoplay muted playsinline></video>
    </div>
    ${p ? `
      <div class="card" data-testid="handover-preview-card">
        <div class="between">
          <div>
            <h3 style="margin:0;">${esc(p.listing?.nameEn)} (${esc(p.listing?.strength)})</h3>
            <div style="color:var(--muted);font-size:13px;">Request <code>${esc(p.requestId)}</code> · Qty: <b>${p.quantity}</b> · Expiry: <b>${esc(p.listing?.expiryDate)}</b> · Batch: ${esc(p.listing?.batchNo ?? '-')}</div>
          </div>
          ${badgeForStatus(p.status)}
        </div>
        ${state.handoverKind === 'DROP' ? `
          <div class="card" style="background:var(--surface);margin-top:12px;">
            <div style="font-weight:700;margin-bottom:6px;">Physical Inspection Checklist</div>
            ${[
              ['packagingIntact', 'Outer packaging intact'],
              ['expiryVerified', 'Expiry date matches listing'],
              ['sealIntact', 'Original manufacturer seal unbroken'],
              ['matchesListing', 'Medicine matches approved listing'],
            ].map(([k, lbl]) => `<label class="check-row"><input type="checkbox" class="insp-chk" data-key="${k}" /> <span>${esc(lbl)}</span></label>`).join('')}
            <div class="field"><label>${esc(t('note'))}</label><input id="insp-note" placeholder="Required if rejecting" /></div>
            <div class="row">
              <button class="btn btn-success" id="btn-receive-accept" data-testid="receive-accept-btn">${esc(t('confirm_receive'))}</button>
              <button class="btn btn-danger" id="btn-receive-reject">${esc(t('reject'))}</button>
            </div>
          </div>
        ` : `
          <div class="card" style="background:var(--surface);margin-top:12px;">
            ${p.rxRequired ? `<div style="margin-bottom:10px;"><button class="btn btn-outline btn-sm" id="btn-view-rx" data-id="${esc(p.requestId)}">${esc(t('view_rx'))}</button></div>` : ''}
            <label class="check-row"><input type="checkbox" id="chk-id-verified" data-testid="chk-id-verified" /> <span>${esc(t('identity_checked'))}</span></label>
            ${p.rxRequired ? `<label class="check-row"><input type="checkbox" id="chk-rx-verified" data-testid="chk-rx-verified" /> <span>${esc(t('rx_verified'))}</span></label>` : ''}
            <div class="row" style="margin-top:12px;">
              <button class="btn btn-success" id="btn-release-submit" data-testid="release-submit-btn">${esc(t('confirm_release'))}</button>
            </div>
          </div>
        `}
      </div>
    ` : ''}
  `;
}

function renderPartnerProfile() {
  const p = state.partnerProfile;
  if (!p) return `<div class="card">Loading partner profile...</div>`;
  return `
    <h2 style="margin-top:0;">${esc(t('nav_partner_profile'))}</h2>
    <div class="card">
      <div class="between" style="margin-bottom:12px;">
        <div><strong>${esc(p.nameEn)}</strong> / ${esc(p.nameAr)}</div>
        <div>${badgeForStatus(p.status)} ${badgeForStatus(p.licenseStatus)}</div>
      </div>
      <div style="color:var(--muted);font-size:13px;margin-bottom:14px;">License: <code>${esc(p.licenseNo)}</code> (Expires ${esc(p.licenseExpiry)})</div>
      <form id="partner-self-form">
        <div class="field"><label>Address (EN)</label><input id="pp-addr-en" value="${esc(p.addressEn)}" required /></div>
        <div class="field"><label>Address (AR)</label><input id="pp-addr-ar" value="${esc(p.addressAr)}" required /></div>
        <div class="field"><label>Working Hours</label><input id="pp-hours" value="${esc(p.workingHours)}" required /></div>
        <button type="submit" class="btn btn-primary">${esc(t('save'))}</button>
      </form>
    </div>
  `;
}

function renderUsers() {
  const rows = state.users.map((u) => `
    <tr>
      <td><b>${esc(u.name)}</b><div style="font-size:12px;color:var(--muted);">${esc(u.mobile)} ${u.email ? `· ${esc(u.email)}` : ''}</div></td>
      <td><span class="badge">${esc(u.role)}</span>${u.partnerId ? `<div style="font-size:11.5px;color:var(--muted);">${esc(u.partnerId)}</div>` : ''}</td>
      <td>${badgeForStatus(u.status)}${u.blockReason ? `<div style="font-size:11.5px;color:var(--danger);">${esc(u.blockReason)}</div>` : ''}</td>
      <td class="row">
        ${u.status !== 'ACTIVE' && u.status !== 'DELETED' ? `<button class="btn btn-success btn-sm usr-status" data-id="${esc(u.id)}" data-status="ACTIVE">${esc(t('activate'))}</button>` : ''}
        ${u.status === 'ACTIVE' && u.id !== api.user?.id ? `
          <button class="btn btn-warn btn-sm usr-status" data-id="${esc(u.id)}" data-status="SUSPENDED">${esc(t('suspend'))}</button>
          <button class="btn btn-danger btn-sm usr-status" data-id="${esc(u.id)}" data-status="BLOCKED">${esc(t('block'))}</button>
        ` : ''}
      </td>
    </tr>
  `).join('');
  return `
    <div class="between" style="margin-bottom:12px;">
      <h2 style="margin:0;">${esc(t('nav_users'))} (${state.users.length})</h2>
      <button class="btn btn-primary" id="btn-new-user" data-testid="new-user-btn">+ ${esc(t('create'))}</button>
    </div>
    <div class="card row">
      <input id="uf-q" placeholder="Search name/mobile/email" value="${esc(state.userFilterQ)}" style="max-width:240px;" />
      <select id="uf-role" style="max-width:170px;">
        <option value="">All roles</option>
        ${['MEMBER', 'REVIEWER', 'PARTNER_STAFF', 'ADMIN', 'AUDITOR'].map((r) => `<option value="${r}" ${state.userFilterRole === r ? 'selected' : ''}>${r}</option>`).join('')}
      </select>
      <select id="uf-status" style="max-width:160px;">
        <option value="">All statuses</option>
        ${['ACTIVE', 'SUSPENDED', 'BLOCKED', 'DELETED'].map((s) => `<option value="${s}" ${state.userFilterStatus === s ? 'selected' : ''}>${s}</option>`).join('')}
      </select>
      <button class="btn btn-outline" id="btn-filter-users">Filter</button>
    </div>
    <div class="card table-wrap">
      <table><thead><tr><th>User</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows || '<tr><td colspan="4">No users found.</td></tr>'}</tbody></table>
    </div>
  `;
}

function renderPartners() {
  const rows = state.partners.map((p) => `
    <tr>
      <td><b>${esc(p.nameEn)}</b><div style="font-size:12px;color:var(--muted);">${esc(p.nameAr)} · ${esc(p.type)}</div></td>
      <td><code>${esc(p.licenseNo)}</code><div style="font-size:12px;color:var(--muted);">Exp: ${esc(p.licenseExpiry)}</div></td>
      <td>${badgeForStatus(p.status)} ${badgeForStatus(p.licenseStatus)}</td>
      <td class="row">
        <button class="btn btn-success btn-sm prt-verify" data-id="${esc(p.id)}" data-dec="VERIFIED">${esc(t('verify_license'))}</button>
        <button class="btn btn-danger btn-sm prt-verify" data-id="${esc(p.id)}" data-dec="REJECTED">${esc(t('reject_license'))}</button>
      </td>
    </tr>
  `).join('');
  return `
    <div class="between" style="margin-bottom:12px;">
      <h2 style="margin:0;">${esc(t('nav_partners'))}</h2>
      <button class="btn btn-primary" id="btn-new-partner" data-testid="new-partner-btn">+ ${esc(t('create'))}</button>
    </div>
    <div class="card table-wrap">
      <table><thead><tr><th>Partner</th><th>License</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table>
    </div>
  `;
}

function renderCatalog() {
  const catOpts = state.categories.map((c) => `<option value="${c.id}">${esc(c.nameEn)}</option>`).join('');
  const catRows = state.categories.map((c) => `<span class="badge" style="margin:3px;">${c.id}. ${esc(c.nameEn)} / ${esc(c.nameAr)}</span>`).join('');
  const medRows = state.catalog.map((m) => `
    <tr>
      <td><b>${esc(m.nameEn)}</b> / ${esc(m.nameAr)}<div style="font-size:12px;color:var(--muted);">${esc(m.activeIngredient)} · ${esc(m.strength)} · ${esc(m.dosageForm)}</div></td>
      <td>${m.rxRequired ? '<span class="badge badge-warn">Rx</span>' : 'OTC'} ${m.restricted ? '<span class="badge badge-danger">RESTRICTED</span>' : '<span class="badge badge-success">Allowed</span>'}</td>
      <td>
        <button class="btn btn-sm ${m.restricted ? 'btn-outline' : 'btn-danger'} med-toggle-restrict" data-id="${esc(m.id)}" data-next="${!m.restricted}">
          ${m.restricted ? 'Unrestrict' : 'Mark Restricted'}
        </button>
      </td>
    </tr>
  `).join('');
  return `
    <h2 style="margin-top:0;">${esc(t('nav_catalog'))}</h2>
    <div class="card">
      <div class="between"><strong>Categories</strong><button class="btn btn-outline btn-sm" id="btn-new-cat">+ Category</button></div>
      <div style="margin-top:8px;">${catRows}</div>
    </div>
    <div class="card">
      <div class="between" style="margin-bottom:10px;"><strong>Medicine Catalog (Abstraction-Occurrence)</strong><button class="btn btn-primary btn-sm" id="btn-new-med" data-cats="${esc(catOpts)}">+ Medicine</button></div>
      <div class="table-wrap"><table><thead><tr><th>Medicine</th><th>Flags</th><th>Action</th></tr></thead><tbody>${medRows}</tbody></table></div>
    </div>
  `;
}

function renderLocations() {
  const govRows = state.governorates.map((g) => `<tr><td>${g.id}</td><td>${esc(g.nameEn)}</td><td>${esc(g.nameAr)}</td><td>${g.lat}, ${g.lng}</td></tr>`).join('');
  const termChips = state.restricted.map((term) => `
    <span class="badge badge-danger" style="margin:3px;">${esc(term)} <button class="del-term" data-term="${esc(term)}" style="background:none;padding:0 4px;color:#9e2222;">×</button></span>
  `).join('');
  return `
    <h2 style="margin-top:0;">${esc(t('nav_locations'))}</h2>
    <div class="card">
      <strong>Restricted Terms (FR-LST-04)</strong>
      <div style="margin:8px 0;">${termChips}</div>
      <div class="row">
        <input id="new-term-input" placeholder="Add restricted medicine or ingredient term" style="max-width:300px;" />
        <button class="btn btn-danger" id="btn-add-term">Add Term</button>
      </div>
    </div>
    <div class="card">
      <div class="between" style="margin-bottom:10px;"><strong>Governorates (${state.governorates.length})</strong><button class="btn btn-primary btn-sm" id="btn-new-gov">+ Governorate</button></div>
      <div class="table-wrap"><table><thead><tr><th>ID</th><th>English</th><th>Arabic</th><th>Coords</th></tr></thead><tbody>${govRows}</tbody></table></div>
    </div>
  `;
}

function renderReports() {
  const rows = state.reports.map((r) => `
    <tr>
      <td><code>${esc(r.targetType)}:${esc(r.targetId)}</code></td>
      <td>${esc(r.category)}<div style="font-size:12.5px;color:var(--muted);">${esc(r.description)}</div></td>
      <td>${badgeForStatus(r.status)}${r.resolutionNote ? `<div style="font-size:12px;color:var(--muted);">${esc(r.resolutionNote)}</div>` : ''}</td>
      <td class="row">
        ${r.status === 'OPEN' ? `
          <button class="btn btn-success btn-sm rep-act" data-id="${esc(r.id)}" data-status="RESOLVED">${esc(t('resolve'))}</button>
          <button class="btn btn-outline btn-sm rep-act" data-id="${esc(r.id)}" data-status="DISMISSED">${esc(t('dismiss'))}</button>
        ` : '-'}
      </td>
    </tr>
  `).join('');
  return `
    <div class="between" style="margin-bottom:12px;"><h2 style="margin:0;">${esc(t('nav_reports'))}</h2><button class="btn btn-primary" id="btn-refresh">${esc(t('refresh'))}</button></div>
    <div class="card table-wrap"><table><thead><tr><th>Target</th><th>Details</th><th>Status</th><th>Action</th></tr></thead><tbody>${rows || '<tr><td colspan="4">No reports.</td></tr>'}</tbody></table></div>
  `;
}

function renderParams() {
  const p = state.params;
  if (!p) return `<div class="card">Loading parameters...</div>`;
  return `
    <h2 style="margin-top:0;">${esc(t('nav_params'))} (Singleton SystemConfiguration)</h2>
    <div class="card">
      <form id="params-form">
        <div class="grid">
          ${Object.entries(p).map(([k, v]) => `
            <div class="field"><label>${esc(k)}</label><input type="number" name="${esc(k)}" value="${esc(v)}" required /></div>
          `).join('')}
        </div>
        <button type="submit" class="btn btn-primary">${esc(t('save'))}</button>
      </form>
    </div>
  `;
}

function renderAudit() {
  const rows = state.audit.map((a) => `
    <tr>
      <td><b>${esc(a.action)}</b></td>
      <td>${esc(a.role ?? 'SYSTEM')}</td>
      <td>${esc(a.objectType ?? '')} <code>${esc(a.objectId ?? '')}</code></td>
      <td><code style="font-size:11.5px;">${esc(JSON.stringify(a.details ?? {}))}</code></td>
      <td>${esc(a.createdAt)}</td>
    </tr>
  `).join('');
  return `
    <h2 style="margin-top:0;">${esc(t('nav_audit'))}</h2>
    <div class="card row">
      <input id="af-action" placeholder="Action e.g. HANDOVER_RELEASED" value="${esc(state.auditAction)}" style="max-width:250px;" />
      <input id="af-obj" placeholder="Object ID" value="${esc(state.auditObjectId)}" style="max-width:220px;" />
      <button class="btn btn-primary" id="btn-filter-audit">Filter</button>
    </div>
    <div class="card table-wrap">
      <table><thead><tr><th>Action</th><th>Role</th><th>Object</th><th>Details</th><th>Timestamp</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No audit entries.</td></tr>'}</tbody></table>
    </div>
  `;
}

function renderBody() {
  switch (state.tab) {
    case 'dashboard': return renderDashboard();
    case 'reviews': return renderReviews();
    case 'review_history': return renderReviewHistory();
    case 'worklist': return renderWorklist();
    case 'handover': return renderHandoverDesk();
    case 'partner_profile': return renderPartnerProfile();
    case 'users': return renderUsers();
    case 'partners': return renderPartners();
    case 'catalog': return renderCatalog();
    case 'locations': return renderLocations();
    case 'reports': return renderReports();
    case 'params': return renderParams();
    case 'audit': return renderAudit();
    default: return '';
  }
}

function render() {
  document.documentElement.lang = state.isAr ? 'ar' : 'en';
  document.documentElement.dir = state.isAr ? 'rtl' : 'ltr';
  const root = document.getElementById('app');

  if (!api.user) {
    root.innerHTML = renderLogin();
    bindLoginEvents();
    return;
  }

  const tabs = tabsForRole(api.user.role);
  if (!state.tab || !tabs.some(([k]) => k === state.tab)) {
    state.tab = tabs[0]?.[0] ?? null;
    if (state.tab) void loadTabData(state.tab).then(() => render());
  }

  root.innerHTML = `
    <div class="shell">
      <aside class="sidebar ${state.sidebarOpen ? 'open' : ''}">
        <div class="brand-row">
          <div class="brand-mark">P</div>
          <div>
            <div style="font-weight:800;">PillPal Staff</div>
            <div style="font-size:11.5px;opacity:0.75;">${esc(api.user.role)}</div>
          </div>
        </div>
        ${tabs.map(([k, lbl]) => `
          <button class="nav-btn ${state.tab === k ? 'active' : ''}" data-tab="${k}" data-testid="nav-${k}">
            <span>${esc(t(lbl))}</span>
          </button>
        `).join('')}
        <div style="flex:1;"></div>
        <button class="nav-btn" id="logout-btn" data-testid="logout-btn">${esc(t('logout'))}</button>
      </aside>
      <div class="main-col">
        <header class="topbar">
          <div class="row">
            <button class="btn btn-outline btn-sm mobile-toggle" id="menu-toggle">☰</button>
            <div>
              <strong>${esc(api.user.name)}</strong>
              <span class="badge" style="margin-inline-start:6px;">${esc(api.user.role)}</span>
            </div>
          </div>
          <div class="row">
            <button class="btn btn-outline btn-sm" id="lang-btn">${state.isAr ? 'EN' : 'العربية'}</button>
          </div>
        </header>
        <main class="content">${renderBody()}</main>
      </div>
    </div>
  `;
  bindShellEvents();
}

// ========================================================================= EVENTS

function bindLoginEvents() {
  document.getElementById('lang-btn')?.addEventListener('click', () => { state.isAr = !state.isAr; render(); });
  document.querySelectorAll('.demo-fill').forEach((b) => {
    b.addEventListener('click', () => {
      document.getElementById('login-id').value = b.dataset.id;
      document.getElementById('login-pw').value = 'Password1';
    });
  });
  document.getElementById('login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('login-id').value.trim();
    const pw = document.getElementById('login-pw').value;
    const errEl = document.getElementById('login-err');
    errEl.textContent = '';
    try {
      const user = await api.login(id, pw);
      const first = tabsForRole(user.role)[0]?.[0];
      state.tab = first;
      render();
      if (first) {
        await loadTabData(first);
        render();
      }
    } catch (err) {
      errEl.textContent = err.code === 'ERR_STAFF_ONLY' ? t('staff_only_err') : (err.message || 'Login failed');
    }
  });
}

function bindShellEvents() {
  document.getElementById('lang-btn')?.addEventListener('click', () => { state.isAr = !state.isAr; render(); });
  document.getElementById('menu-toggle')?.addEventListener('click', () => { state.sidebarOpen = !state.sidebarOpen; render(); });
  document.getElementById('logout-btn')?.addEventListener('click', async () => { await api.logout(); state.tab = null; render(); });
  document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => selectTab(b.dataset.tab)));
  document.getElementById('btn-refresh')?.addEventListener('click', () => selectTab(state.tab));

  document.getElementById('btn-run-expiry')?.addEventListener('click', async () => {
    try {
      const res = await api.post('/admin/jobs/expiry');
      toast(`Expiry job finished: unpublished=${res.listingsUnpublished}, expired=${res.requestsExpired}`);
      await selectTab('dashboard');
    } catch (err) { toast(err.message, true); }
  });

  // Reviews
  document.querySelectorAll('.rev-act').forEach((b) => {
    b.addEventListener('click', async () => {
      const id = b.dataset.id;
      const decision = b.dataset.decision;
      const checklist = {};
      document.querySelectorAll(`.chk-${CSS.escape(id)}`).forEach((c) => { checklist[c.dataset.key] = c.checked; });
      const note = document.getElementById(`rev-note-${id}`)?.value ?? '';
      try {
        await api.patch(`/reviews/${id}`, { decision, checklist, note: note || undefined });
        toast(`Listing ${decision}`);
        await selectTab('reviews');
      } catch (err) { toast(err.message, true); }
    });
  });

  // Worklist actions
  document.querySelectorAll('.goto-handover').forEach((b) => b.addEventListener('click', () => {
    state.handoverKind = b.dataset.kind;
    selectTab('handover');
  }));
  document.querySelectorAll('.open-disp').forEach((b) => b.addEventListener('click', () => {
    const reqId = b.dataset.id;
    openModal(`
      <h3>Record Return / Disposal</h3>
      <form id="disp-form">
        <div class="field"><label>Disposition Action</label>
          <select id="disp-action"><option value="RETURNED_TO_DONOR">RETURNED_TO_DONOR</option><option value="DISPOSED">DISPOSED</option></select>
        </div>
        <div class="field"><label>Reason / Notes</label><textarea id="disp-note" rows="3" required minlength="3"></textarea></div>
        <div class="row"><button type="submit" class="btn btn-danger">${esc(t('save'))}</button><button type="button" class="btn btn-outline" id="m-close">${esc(t('close'))}</button></div>
      </form>
    `, (m) => {
      m.querySelector('#m-close').onclick = closeModal;
      m.querySelector('#disp-form').onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api.post(`/handovers/${reqId}/disposition`, {
            action: m.querySelector('#disp-action').value,
            note: m.querySelector('#disp-note').value,
          });
          closeModal();
          toast('Disposition recorded');
          await selectTab('worklist');
        } catch (err) { toast(err.message, true); }
      };
    });
  }));

  // Handover desk
  document.querySelectorAll('.set-kind').forEach((b) => b.addEventListener('click', () => {
    state.handoverKind = b.dataset.kind;
    state.handoverPreview = null;
    render();
  }));
  document.getElementById('handover-code-input')?.addEventListener('input', (e) => { state.handoverInput = e.target.value; });
  document.getElementById('btn-preview-handover')?.addEventListener('click', async () => {
    const raw = (document.getElementById('handover-code-input')?.value ?? '').trim();
    state.handoverInput = raw;
    if (!raw) return toast('Enter code or QR payload', true);
    const body = raw.startsWith('PILLPAL|') ? { qr: raw } : { code: raw };
    try {
      const endpoint = state.handoverKind === 'DROP' ? '/handovers/drop/preview' : '/handovers/collect/preview';
      state.handoverPreview = await api.post(endpoint, body);
      render();
    } catch (err) { toast(err.message, true); }
  });
  document.getElementById('qr-file-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!('BarcodeDetector' in window)) return toast('BarcodeDetector not supported in this browser; enter code manually.', true);
    try {
      const bmp = await createImageBitmap(file);
      const det = new BarcodeDetector({ formats: ['qr_code'] });
      const hits = await det.detect(bmp);
      if (!hits.length) return toast('No QR code found in image', true);
      state.handoverInput = hits[0].rawValue;
      render();
    } catch (err) { toast(err.message, true); }
  });
  document.getElementById('btn-camera-scan')?.addEventListener('click', async () => {
    if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) {
      return toast('Live camera QR scanner unsupported here; use code/QR input or image upload.', true);
    }
    const video = document.getElementById('qr-video');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      video.srcObject = stream;
      video.style.display = 'block';
      const det = new BarcodeDetector({ formats: ['qr_code'] });
      const tick = async () => {
        if (!video.srcObject) return;
        const hits = await det.detect(video).catch(() => []);
        if (hits.length) {
          stream.getTracks().forEach((tr) => tr.stop());
          video.srcObject = null;
          state.handoverInput = hits[0].rawValue;
          render();
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    } catch (err) { toast(err.message, true); }
  });

  document.getElementById('btn-receive-accept')?.addEventListener('click', async () => {
    const raw = state.handoverInput.trim();
    const body = raw.startsWith('PILLPAL|') ? { qr: raw } : { code: raw };
    const checklist = {};
    document.querySelectorAll('.insp-chk').forEach((c) => { checklist[c.dataset.key] = c.checked; });
    try {
      await api.post('/handovers/receive', { ...body, result: 'ACCEPTED', checklist, note: document.getElementById('insp-note')?.value || undefined });
      toast('Medicine inspected and ready for collection');
      state.handoverPreview = null;
      state.handoverInput = '';
      render();
    } catch (err) { toast(err.message, true); }
  });
  document.getElementById('btn-receive-reject')?.addEventListener('click', async () => {
    const raw = state.handoverInput.trim();
    const body = raw.startsWith('PILLPAL|') ? { qr: raw } : { code: raw };
    try {
      await api.post('/handovers/receive', { ...body, result: 'REJECTED', note: document.getElementById('insp-note')?.value || '' });
      toast('Inspection rejected');
      state.handoverPreview = null;
      state.handoverInput = '';
      render();
    } catch (err) { toast(err.message, true); }
  });
  document.getElementById('btn-view-rx')?.addEventListener('click', async (e) => {
    try {
      const url = await api.fetchPrivateBlobUrl(`/requests/${e.target.dataset.id}/prescription`);
      state.rxObjectUrl = url;
      openModal(`<h3>Prescription Document</h3><img src="${url}" style="max-width:100%;border-radius:10px;" /><div style="margin-top:12px;"><button class="btn btn-outline" id="m-close">${esc(t('close'))}</button></div>`, (m) => {
        m.querySelector('#m-close').onclick = closeModal;
      });
    } catch (err) { toast(err.message, true); }
  });
  document.getElementById('btn-release-submit')?.addEventListener('click', async () => {
    const raw = state.handoverInput.trim();
    const body = raw.startsWith('PILLPAL|') ? { qr: raw } : { code: raw };
    const identityChecked = !!document.getElementById('chk-id-verified')?.checked;
    const rxEl = document.getElementById('chk-rx-verified');
    const prescriptionVerified = rxEl ? !!rxEl.checked : undefined;
    try {
      await api.post('/handovers/release', { ...body, identityChecked, ...(prescriptionVerified !== undefined ? { prescriptionVerified } : {}) });
      toast('Handover completed!');
      state.handoverPreview = null;
      state.handoverInput = '';
      render();
    } catch (err) { toast(err.message, true); }
  });

  // Partner self-profile
  document.getElementById('partner-self-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      state.partnerProfile = await api.patch('/partner/profile', {
        addressEn: document.getElementById('pp-addr-en').value,
        addressAr: document.getElementById('pp-addr-ar').value,
        workingHours: document.getElementById('pp-hours').value,
      });
      toast('Partner profile updated');
      render();
    } catch (err) { toast(err.message, true); }
  });

  // Users admin
  document.getElementById('btn-filter-users')?.addEventListener('click', () => {
    state.userFilterQ = document.getElementById('uf-q').value;
    state.userFilterRole = document.getElementById('uf-role').value;
    state.userFilterStatus = document.getElementById('uf-status').value;
    selectTab('users');
  });
  document.querySelectorAll('.usr-status').forEach((b) => b.addEventListener('click', async () => {
    const status = b.dataset.status;
    let reason = null;
    if (status !== 'ACTIVE') {
      reason = window.prompt(`Reason for ${status}:`, 'Policy enforcement');
      if (!reason) return;
    }
    try {
      await api.patch(`/admin/users/${b.dataset.id}/status`, { status, reason });
      toast(`User updated to ${status}`);
      await selectTab('users');
    } catch (err) { toast(err.message, true); }
  }));
  document.getElementById('btn-new-user')?.addEventListener('click', () => {
    openModal(`
      <h3>Create Account</h3>
      <form id="nu-form">
        <div class="field"><label>Name</label><input id="nu-name" required /></div>
        <div class="field"><label>Mobile (01XXXXXXXXX)</label><input id="nu-mobile" required /></div>
        <div class="field"><label>Password</label><input id="nu-pw" type="password" value="Password1" required /></div>
        <div class="field"><label>Role</label><select id="nu-role"><option>REVIEWER</option><option>PARTNER_STAFF</option><option>AUDITOR</option><option>ADMIN</option><option>MEMBER</option></select></div>
        <div class="field"><label>Partner (if PARTNER_STAFF)</label><select id="nu-partner">${state.partners.map((p) => `<option value="${esc(p.id)}">${esc(p.nameEn)}</option>`).join('')}</select></div>
        <div class="row"><button type="submit" class="btn btn-primary">${esc(t('create'))}</button><button type="button" class="btn btn-outline" id="m-close">${esc(t('close'))}</button></div>
      </form>
    `, (m) => {
      m.querySelector('#m-close').onclick = closeModal;
      m.querySelector('#nu-form').onsubmit = async (e) => {
        e.preventDefault();
        try {
          const role = m.querySelector('#nu-role').value;
          await api.post('/admin/users', {
            name: m.querySelector('#nu-name').value,
            mobile: m.querySelector('#nu-mobile').value,
            password: m.querySelector('#nu-pw').value,
            role,
            ...(role === 'PARTNER_STAFF' ? { partnerId: m.querySelector('#nu-partner').value } : {}),
          });
          closeModal();
          toast('Account created');
          await selectTab('users');
        } catch (err) { toast(err.message, true); }
      };
    });
  });

  // Partners admin
  document.querySelectorAll('.prt-verify').forEach((b) => b.addEventListener('click', async () => {
    const dec = b.dataset.dec;
    const note = dec === 'REJECTED' ? window.prompt('Rejection reason:', 'Expired or invalid license') : 'License verified by Admin';
    if (dec === 'REJECTED' && !note) return;
    try {
      await api.post(`/admin/partners/${b.dataset.id}/verify-license`, { decision: dec, note });
      toast(`Partner license ${dec}`);
      await selectTab('partners');
    } catch (err) { toast(err.message, true); }
  }));
  document.getElementById('btn-new-partner')?.addEventListener('click', () => {
    openModal(`
      <h3>Create Partner</h3>
      <form id="np-form">
        <div class="field"><label>Type</label><select id="np-type"><option>PHARMACY</option><option>NGO</option></select></div>
        <div class="field"><label>Name (EN)</label><input id="np-en" required /></div>
        <div class="field"><label>Name (AR)</label><input id="np-ar" required /></div>
        <div class="field"><label>Address (EN)</label><input id="np-aen" required /></div>
        <div class="field"><label>Address (AR)</label><input id="np-aar" required /></div>
        <div class="field"><label>Governorate</label><select id="np-gov">${state.governorates.map((g) => `<option value="${g.id}">${esc(g.nameEn)}</option>`).join('')}</select></div>
        <div class="field"><label>License No</label><input id="np-lic" required /></div>
        <div class="field"><label>License Expiry (YYYY-MM-DD)</label><input id="np-exp" value="2030-12-31" required /></div>
        <div class="field"><label>Working Hours</label><input id="np-hrs" value="09:00 - 22:00" required /></div>
        <label class="check-row"><input type="checkbox" id="np-ver" checked /> <span>Verify License Immediately</span></label>
        <div class="row"><button type="submit" class="btn btn-primary">${esc(t('create'))}</button><button type="button" class="btn btn-outline" id="m-close">${esc(t('close'))}</button></div>
      </form>
    `, (m) => {
      m.querySelector('#m-close').onclick = closeModal;
      m.querySelector('#np-form').onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api.post('/admin/partners', {
            type: m.querySelector('#np-type').value,
            nameEn: m.querySelector('#np-en').value,
            nameAr: m.querySelector('#np-ar').value,
            addressEn: m.querySelector('#np-aen').value,
            addressAr: m.querySelector('#np-aar').value,
            governorateId: Number(m.querySelector('#np-gov').value),
            licenseNo: m.querySelector('#np-lic').value,
            licenseExpiry: m.querySelector('#np-exp').value,
            workingHours: m.querySelector('#np-hrs').value,
            verifyLicense: m.querySelector('#np-ver').checked,
          });
          closeModal();
          toast('Partner created');
          await selectTab('partners');
        } catch (err) { toast(err.message, true); }
      };
    });
  });

  // Catalog & Categories
  document.querySelectorAll('.med-toggle-restrict').forEach((b) => b.addEventListener('click', async () => {
    try {
      await api.patch(`/admin/catalog/${b.dataset.id}`, { restricted: b.dataset.next === 'true' });
      toast('Catalog updated');
      await selectTab('catalog');
    } catch (err) { toast(err.message, true); }
  }));
  document.getElementById('btn-new-cat')?.addEventListener('click', async () => {
    const en = window.prompt('Category name (EN):');
    const ar = window.prompt('Category name (AR):');
    if (!en || !ar) return;
    try { await api.post('/admin/categories', { nameEn: en, nameAr: ar }); toast('Category added'); await selectTab('catalog'); }
    catch (err) { toast(err.message, true); }
  });
  document.getElementById('btn-new-med')?.addEventListener('click', () => {
    openModal(`
      <h3>Add Catalog Medicine</h3>
      <form id="nm-form">
        <div class="field"><label>Name (EN)</label><input id="nm-en" required /></div>
        <div class="field"><label>Name (AR)</label><input id="nm-ar" required /></div>
        <div class="field"><label>Active Ingredient</label><input id="nm-ing" required /></div>
        <div class="field"><label>Strength</label><input id="nm-str" required /></div>
        <div class="field"><label>Dosage Form</label><select id="nm-form-f"><option>tablet</option><option>capsule</option><option>syrup</option><option>injection</option><option>cream</option><option>drops</option><option>inhaler</option></select></div>
        <div class="field"><label>Category</label><select id="nm-cat">${state.categories.map((c) => `<option value="${c.id}">${esc(c.nameEn)}</option>`).join('')}</select></div>
        <label class="check-row"><input type="checkbox" id="nm-rx" /> <span>Prescription Required</span></label>
        <div class="row"><button type="submit" class="btn btn-primary">${esc(t('create'))}</button><button type="button" class="btn btn-outline" id="m-close">${esc(t('close'))}</button></div>
      </form>
    `, (m) => {
      m.querySelector('#m-close').onclick = closeModal;
      m.querySelector('#nm-form').onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api.post('/admin/catalog', {
            nameEn: m.querySelector('#nm-en').value,
            nameAr: m.querySelector('#nm-ar').value,
            activeIngredient: m.querySelector('#nm-ing').value,
            strength: m.querySelector('#nm-str').value,
            dosageForm: m.querySelector('#nm-form-f').value,
            categoryId: Number(m.querySelector('#nm-cat').value),
            rxRequired: m.querySelector('#nm-rx').checked,
          });
          closeModal();
          toast('Medicine added');
          await selectTab('catalog');
        } catch (err) { toast(err.message, true); }
      };
    });
  });

  // Locations & Restricted terms
  document.getElementById('btn-add-term')?.addEventListener('click', async () => {
    const term = document.getElementById('new-term-input').value.trim();
    if (!term) return;
    try { await api.post('/admin/restricted', { term }); toast('Term added'); await selectTab('locations'); }
    catch (err) { toast(err.message, true); }
  });
  document.querySelectorAll('.del-term').forEach((b) => b.addEventListener('click', async () => {
    try { await api.del(`/admin/restricted/${encodeURIComponent(b.dataset.term)}`); toast('Term removed'); await selectTab('locations'); }
    catch (err) { toast(err.message, true); }
  }));
  document.getElementById('btn-new-gov')?.addEventListener('click', async () => {
    const en = window.prompt('Governorate (EN):');
    const ar = window.prompt('Governorate (AR):');
    if (!en || !ar) return;
    try { await api.post('/admin/governorates', { nameEn: en, nameAr: ar, lat: 30.05, lng: 31.25 }); toast('Governorate added'); await selectTab('locations'); }
    catch (err) { toast(err.message, true); }
  });

  // Reports
  document.querySelectorAll('.rep-act').forEach((b) => b.addEventListener('click', async () => {
    const note = window.prompt('Resolution note:', 'Reviewed by moderation');
    if (!note) return;
    try {
      await api.patch(`/admin/reports/${b.dataset.id}`, { status: b.dataset.status, resolutionNote: note });
      toast('Report updated');
      await selectTab('reports');
    } catch (err) { toast(err.message, true); }
  }));

  // Params
  document.getElementById('params-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const patch = {};
    new FormData(e.target).forEach((v, k) => { patch[k] = Number(v); });
    try { state.params = await api.put('/admin/params', patch); toast('Parameters updated immediately'); render(); }
    catch (err) { toast(err.message, true); }
  });

  // Audit
  document.getElementById('btn-filter-audit')?.addEventListener('click', () => {
    state.auditAction = document.getElementById('af-action').value;
    state.auditObjectId = document.getElementById('af-obj').value;
    selectTab('audit');
  });
}

render();
