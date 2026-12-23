/**
 * Push notification provider seam (FCM HTTP v1 / webhook / local noop).
 * Returns `{ ok: boolean, unregistered?: boolean }` so stale device tokens can be pruned cleanly.
 */
export function createNoopPushProvider() {
  const outbox = [];
  return {
    kind: 'noop',
    outbox,
    async send({ token, platform, title, body, data }) {
      outbox.push({ token, platform, title, body, data });
      if (outbox.length > 200) outbox.shift();
      return { ok: true };
    },
  };
}

export function createFcmHttpProvider({
  projectId,
  accessToken,
  endpoint = null,
  timeoutMs = 10_000,
  fetchFn = fetch,
}) {
  const url = endpoint || `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`;
  return {
    kind: 'fcm',
    async send({ token, title, body, data = {} }) {
      const stringData = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)]));
      const res = await fetchFn(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token,
            notification: { title, body },
            data: stringData,
          },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return { ok: true };
      const text = await res.text().catch(() => '');
      const unregistered = res.status === 404 || res.status === 410 || text.includes('UNREGISTERED');
      return { ok: false, status: res.status, unregistered };
    },
  };
}

export function createWebhookPushProvider({
  webhookUrl,
  apiKey = null,
  timeoutMs = 10_000,
  fetchFn = fetch,
}) {
  return {
    kind: 'webhook',
    async send(payload) {
      const res = await fetchFn(webhookUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return { ok: true };
      return { ok: false, status: res.status, unregistered: res.status === 410 };
    },
  };
}

export function createPushProvider(config, deps = {}) {
  if (config.pushProvider === 'fcm') {
    return createFcmHttpProvider({
      projectId: config.fcmProjectId,
      accessToken: config.fcmAccessToken,
      timeoutMs: config.externalTimeoutMs,
      ...deps,
    });
  }
  if (config.pushProvider === 'webhook') {
    return createWebhookPushProvider({
      webhookUrl: config.pushWebhookUrl,
      apiKey: config.pushApiKey,
      timeoutMs: config.externalTimeoutMs,
      ...deps,
    });
  }
  return createNoopPushProvider();
}
