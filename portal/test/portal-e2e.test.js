import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { startApp, listingForm, requestForm, jpeg } from '../../backend/test/helpers.js';
import { createPortalServer } from '../server.js';

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

function findBrowser() {
  return CHROME_CANDIDATES.find((p) => fs.existsSync(p)) ?? null;
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.openPromise = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }

  async send(method, params = {}) {
    await this.openPromise;
    const id = ++this.id;
    const p = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }

  async evalJs(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || 'JS evaluation error');
    return res.result?.value;
  }

  async waitFor(selector, timeoutMs = 8000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const found = await this.evalJs(`!!document.querySelector(${JSON.stringify(selector)})`);
      if (found) return;
      await new Promise((r) => setTimeout(r, 80));
    }
    throw new Error(`Timed out waiting for selector: ${selector}`);
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

describe('Staff Web Portal real Chrome browser verification', () => {
  const browserPath = findBrowser();
  let backend, portalServer, portalUrl, chromeProc, userDataDir, cdp;

  before(async () => {
    if (!browserPath) return;
    backend = await startApp({ corsOrigins: true });
    portalServer = createPortalServer({ apiBaseUrl: backend.base });
    await new Promise((r) => portalServer.listen(0, '127.0.0.1', r));
    const { port } = portalServer.address();
    portalUrl = `http://127.0.0.1:${port}`;

    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pillpal-chrome-'));
    chromeProc = spawn(browserPath, [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      portalUrl,
    ], { stdio: ['ignore', 'pipe', 'pipe'] });

    const wsUrl = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Chrome DevTools startup timeout')), 15000);
      const onData = (chunk) => {
        const text = String(chunk);
        const m = text.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      };
      chromeProc.stderr.on('data', onData);
      chromeProc.stdout.on('data', onData);
      chromeProc.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Chrome exited early with code ${code}`));
      });
    });

    const pages = await (await fetch(`${wsUrl.replace('ws://', 'http://').split('/devtools/')[0]}/json/list`)).json();
    cdp = new CdpClient(pages[0].webSocketDebuggerUrl);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.waitFor('#login-form');
  });

  after(async () => {
    cdp?.close();
    if (chromeProc) {
      chromeProc.kill();
      await new Promise((r) => chromeProc.once('exit', r)).catch(() => {});
    }
    if (portalServer) await new Promise((r) => portalServer.close(r));
    if (backend) await backend.close();
    if (userDataDir) fs.rmSync(userDataDir, { recursive: true, force: true });
  });

  it('logs in as Admin, loads KPIs, rejects MEMBER accounts, reviews listing as Reviewer, and completes handover in Partner desk', { skip: !browserPath ? 'No headless Chrome/Edge installed' : false }, async () => {
    // Prepare synthetic users + pending listing + ready collection via backend API
    const donor = await backend.makeUser();
    const seeker = await backend.makeUser();
    await backend.makeUser({ role: 'ADMIN', mobile: '01555555555' });
    await backend.makeUser({ role: 'REVIEWER', mobile: '01111111111' });
    await backend.makeUser({ role: 'PARTNER_STAFF', mobile: '01222222222', partnerId: 'p1' });

    const created = await backend.call('POST', '/api/v1/listings', {
      token: donor.token,
      form: await listingForm(backend, { quantity: 5, partnerId: 'p1' }),
    });
    assert.equal(created.status, 201);

    // 1. Member account is refused by Staff Web Portal
    await cdp.evalJs(`
      document.getElementById('login-id').value = ${JSON.stringify(donor.mobile)};
      document.getElementById('login-pw').value = 'Password1';
      document.querySelector('[data-testid="login-submit"]').click();
    `);
    await new Promise((r) => setTimeout(r, 350));
    const memberErr = await cdp.evalJs(`document.getElementById('login-err')?.textContent || ''`);
    assert.match(memberErr, /staff/i);

    // 2. Admin login -> Dashboard KPI renders
    await cdp.evalJs(`
      document.getElementById('login-id').value = '01555555555';
      document.getElementById('login-pw').value = 'Password1';
      document.querySelector('[data-testid="login-submit"]').click();
    `);
    await cdp.waitFor('[data-testid="kpi-users"]');
    const kpiUsers = Number(await cdp.evalJs(`document.querySelector('[data-testid="kpi-users"]').textContent`));
    assert.ok(kpiUsers >= 4);

    // Logout
    await cdp.evalJs(`document.querySelector('[data-testid="logout-btn"]').click()`);
    await cdp.waitFor('#login-form');

    // 3. Reviewer login -> 5-point checklist + Approve pending listing in UI
    await cdp.evalJs(`
      document.getElementById('login-id').value = '01111111111';
      document.getElementById('login-pw').value = 'Password1';
      document.querySelector('[data-testid="login-submit"]').click();
    `);
    await cdp.waitFor(`[data-testid="approve-${created.data.id}"]`);
    await cdp.evalJs(`
      document.querySelectorAll('.chk-' + ${JSON.stringify(created.data.id)}).forEach((el) => { el.checked = true; });
      document.querySelector('[data-testid="approve-${created.data.id}"]').click();
    `);
    await new Promise((r) => setTimeout(r, 400));
    assert.equal((await backend.call('GET', `/api/v1/listings/${created.data.id}`)).data.status, 'APPROVED');

    // Create & accept request so Partner Staff can receive & release via QR Desk in UI
    const reqRes = await backend.call('POST', '/api/v1/requests', {
      token: seeker.token,
      form: requestForm({ listingId: created.data.id, quantity: 2, partnerId: 'p1' }, await jpeg()),
    });
    const accRes = await backend.call('PATCH', `/api/v1/requests/${reqRes.data.id}`, {
      token: donor.token,
      json: { action: 'ACCEPT' },
    });

    await cdp.evalJs(`document.querySelector('[data-testid="logout-btn"]').click()`);
    await cdp.waitFor('#login-form');

    // 4. Partner Staff login -> Handover Desk DROP receive + COLLECT release with identity verification checkbox
    await cdp.evalJs(`
      document.getElementById('login-id').value = '01222222222';
      document.getElementById('login-pw').value = 'Password1';
      document.querySelector('[data-testid="login-submit"]').click();
    `);
    await cdp.waitFor('[data-testid="nav-handover"]');
    await cdp.evalJs(`document.querySelector('[data-testid="nav-handover"]').click()`);
    await cdp.waitFor('[data-testid="handover-input"]');

    await cdp.evalJs(`(() => {
      const inp = document.querySelector('[data-testid="handover-input"]');
      inp.value = ${JSON.stringify(accRes.data.qr)};
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-testid="preview-handover-btn"]').click();
    })()`);
    await cdp.waitFor('[data-testid="receive-accept-btn"]');
    await cdp.evalJs(`
      document.querySelectorAll('.insp-chk').forEach((el) => { el.checked = true; });
      document.querySelector('[data-testid="receive-accept-btn"]').click();
    `);
    await new Promise((r) => setTimeout(r, 400));

    const seekerReq = await backend.call('GET', `/api/v1/requests/${reqRes.data.id}`, { token: seeker.token });
    assert.equal(seekerReq.data.status, 'READY_FOR_COLLECTION');

    await cdp.evalJs(`
      document.querySelector('.set-kind[data-kind="COLLECT"]').click();
    `);
    await cdp.waitFor('[data-testid="handover-input"]');
    await cdp.evalJs(`(() => {
      const inp = document.querySelector('[data-testid="handover-input"]');
      inp.value = ${JSON.stringify(seekerReq.data.qr)};
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-testid="preview-handover-btn"]').click();
    })()`);
    await cdp.waitFor('[data-testid="release-submit-btn"]');
    await cdp.evalJs(`
      document.querySelector('[data-testid="chk-id-verified"]').checked = true;
      document.querySelector('[data-testid="release-submit-btn"]').click();
    `);
    await new Promise((r) => setTimeout(r, 450));
    assert.equal((await backend.call('GET', `/api/v1/requests/${reqRes.data.id}`, { token: seeker.token })).data.status, 'COMPLETED');
  });
});
