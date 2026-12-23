/**
 * Email notification provider seam (noop / HTTP webhook).
 */
export function createNoopEmailProvider() {
  const outbox = [];
  return {
    kind: 'noop',
    outbox,
    async send({ to, subject, text }) {
      outbox.push({ to, subject, text });
      if (outbox.length > 200) outbox.shift();
      return { ok: true };
    },
  };
}

export function createWebhookEmailProvider({
  webhookUrl,
  apiKey = null,
  from = 'no-reply@pillpal.local',
  timeoutMs = 10_000,
  fetchFn = fetch,
}) {
  return {
    kind: 'webhook',
    async send({ to, subject, text }) {
      const res = await fetchFn(webhookUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({ from, to, subject, text }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`Email gateway returned status ${res.status}`);
      return { ok: true };
    },
  };
}

export function createEmailProvider(config, deps = {}) {
  if (config.emailProvider === 'webhook') {
    return createWebhookEmailProvider({
      webhookUrl: config.emailWebhookUrl,
      apiKey: config.emailApiKey,
      from: config.emailFrom,
      timeoutMs: config.externalTimeoutMs,
      ...deps,
    });
  }
  return createNoopEmailProvider();
}
