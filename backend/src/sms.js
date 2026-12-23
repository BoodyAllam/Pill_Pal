import { ApiError } from './errors.js';

const maskMobile = (m) => `***${String(m ?? '').slice(-4)}`;

/**
 * Development/test SMS gateway. Never logs OTP/message text in production.
 * In development with `log: true`, logs only when `allowBodyLog` is enabled.
 */
export function createSmsLogger({ log = false, allowBodyLog = true } = {}) {
  const outbox = [];
  return {
    kind: 'log',
    outbox,
    async send(mobile, text) {
      outbox.push({ mobile, text });
      if (outbox.length > 200) outbox.shift();
      if (log) {
        console.log(allowBodyLog ? `[sms] -> ${mobile}: ${text}` : `[sms] -> ${maskMobile(mobile)} (dispatched)`);
      }
    },
  };
}

/** Generic HTTP webhook SMS adapter for local Egyptian/international SMS aggregators. */
export function createWebhookSmsProvider({
  webhookUrl,
  apiKey = null,
  senderId = 'PillPal',
  timeoutMs = 10_000,
  fetchFn = fetch,
}) {
  return {
    kind: 'webhook',
    async send(mobile, text) {
      let res;
      try {
        res = await fetchFn(webhookUrl, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify({ to: mobile, text, senderId }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        throw new ApiError(502, 'ERR_SMS_DELIVERY_FAILED', 'SMS gateway request failed', { reason: err.name || 'NetworkError' });
      }
      if (!res.ok) {
        throw new ApiError(502, 'ERR_SMS_DELIVERY_FAILED', `SMS gateway returned status ${res.status}`);
      }
    },
  };
}

/** Twilio REST Messages API adapter (zero external SDK dependencies). */
export function createTwilioSmsProvider({
  accountSid,
  authToken,
  from,
  timeoutMs = 10_000,
  fetchFn = fetch,
}) {
  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
  const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
  const toE164 = (m) => (String(m).startsWith('+') ? m : `+2${m}`); // Egyptian 01xxxxxxxxx -> +201xxxxxxxxx

  return {
    kind: 'twilio',
    async send(mobile, text) {
      const body = new URLSearchParams({ To: toE164(mobile), From: from, Body: text }).toString();
      let res;
      try {
        res = await fetchFn(url, {
          method: 'POST',
          headers: {
            authorization: `Basic ${auth}`,
            'content-type': 'application/x-www-form-urlencoded',
          },
          body,
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        throw new ApiError(502, 'ERR_SMS_DELIVERY_FAILED', 'SMS gateway request failed', { reason: err.name || 'NetworkError' });
      }
      if (!res.ok) {
        throw new ApiError(502, 'ERR_SMS_DELIVERY_FAILED', `SMS gateway returned status ${res.status}`);
      }
    },
  };
}

export function createSmsProvider(config, deps = {}) {
  if (config.smsProvider === 'webhook') {
    return createWebhookSmsProvider({
      webhookUrl: config.smsWebhookUrl,
      apiKey: config.smsApiKey,
      senderId: config.smsSenderId,
      timeoutMs: config.externalTimeoutMs,
      ...deps,
    });
  }
  if (config.smsProvider === 'twilio') {
    return createTwilioSmsProvider({
      accountSid: config.twilioAccountSid,
      authToken: config.twilioAuthToken,
      from: config.twilioFrom,
      timeoutMs: config.externalTimeoutMs,
      ...deps,
    });
  }
  return createSmsLogger({ log: config.logRequests, allowBodyLog: !config.isProd });
}
