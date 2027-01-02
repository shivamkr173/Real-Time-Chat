// Web Push (VAPID) notification helper
let webpush = null;
try {
  webpush = require('web-push');
} catch {
  webpush = null;
}

let vapidInitialised = false;

function getVapidConfig() {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || 'mailto:support@krcc.app').trim();
  return {
    configured: Boolean(webpush && publicKey && privateKey),
    publicKey,
    privateKey,
    subject,
  };
}

function ensureVapid() {
  const cfg = getVapidConfig();
  if (!cfg.configured) return false;
  if (!vapidInitialised) {
    try {
      webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
      vapidInitialised = true;
    } catch (err) {
      console.error('Web Push VAPID setup failed:', err.message);
      return false;
    }
  }
  return true;
}

function isConfigured() {
  return ensureVapid();
}

function getPublicKey() {
  const cfg = getVapidConfig();
  return cfg.configured ? cfg.publicKey : null;
}

async function sendPushToSubscriptions(subscriptions = [], payload = {}, onExpired) {
  if (!ensureVapid() || !Array.isArray(subscriptions) || subscriptions.length === 0) {
    return { sent: 0, failed: 0, skipped: true };
  }
  const body = JSON.stringify({
    title: payload.title || 'KRCC Chat',
    body: payload.body || 'You have a new notification',
    icon: payload.icon || '/krcc-logo-192.png',
    badge: payload.badge || '/favicon-64.png',
    tag: payload.tag || 'krcc-general',
    url: payload.url || '/',
    data: payload.data || {},
  });

  let sent = 0;
  let failed = 0;
  await Promise.all(
    subscriptions.map(async (sub) => {
      if (!sub || !sub.endpoint) return;
      try {
        await webpush.sendNotification(sub, body, { TTL: 3600 });
        sent += 1;
      } catch (err) {
        failed += 1;
        const code = err?.statusCode;
        if ((code === 404 || code === 410) && typeof onExpired === 'function') {
          try { await onExpired(sub.endpoint); } catch {}
        }
      }
    })
  );
  return { sent, failed, skipped: false };
}

module.exports = {
  isConfigured,
  getPublicKey,
  sendPushToSubscriptions,
};
