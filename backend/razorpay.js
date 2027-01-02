// Zero-dependency Razorpay order creation & HMAC-SHA256 signature verification
const crypto = require('crypto');

function getConfig() {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  return {
    configured: Boolean(keyId && keySecret),
    keyId,
    keySecret,
  };
}

function isConfigured() {
  return getConfig().configured;
}

function getKeyId() {
  const cfg = getConfig();
  return cfg.configured ? cfg.keyId : null;
}

async function createOrder({ amountInr, receipt, notes = {} }) {
  const cfg = getConfig();
  if (!cfg.configured) {
    const err = new Error('Razorpay keys are not configured on the server.');
    err.status = 503;
    throw err;
  }
  const paise = Math.round(Number(amountInr) * 100);
  if (!Number.isFinite(paise) || paise < 100) {
    const err = new Error('Minimum payable amount is ₹1.');
    err.status = 400;
    throw err;
  }

  const auth = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: paise,
      currency: 'INR',
      receipt: String(receipt || `rcpt_${Date.now()}`).slice(0, 40),
      notes,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.id) {
    const err = new Error(data?.error?.description || `Razorpay order creation failed (${res.status})`);
    err.status = res.status >= 400 && res.status < 500 ? res.status : 502;
    throw err;
  }
  return data;
}

function verifyPaymentSignature({ orderId, paymentId, signature }) {
  const cfg = getConfig();
  if (!cfg.configured || !orderId || !paymentId || !signature) return false;
  const expected = crypto
    .createHmac('sha256', cfg.keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

module.exports = {
  isConfigured,
  getKeyId,
  createOrder,
  verifyPaymentSignature,
};
