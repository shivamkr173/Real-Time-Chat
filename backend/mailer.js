const nodemailer = require('nodemailer');

let cachedTransporter = null;
let cachedKey = '';

function getMailConfig() {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER || '';
  const pass = process.env.SMTP_PASS || '';
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465;
  const gasUrl = (process.env.GAS_MAIL_URL || '').trim();
  const gasSecret = (process.env.GAS_MAIL_SECRET || '').trim();
  const resendKey = process.env.RESEND_API_KEY || '';
  const brevoKey = process.env.BREVO_API_KEY || '';
  const from = process.env.EMAIL_FROM || (user ? `KRCC Chat <${user}>` : 'KRCC Chat <no-reply@krcc.app>');
  const smtpConfigured = Boolean(user && pass);
  const configured = Boolean(gasUrl || resendKey || brevoKey || smtpConfigured);
  const provider = gasUrl ? 'gas' : resendKey ? 'resend' : brevoKey ? 'brevo' : smtpConfigured ? 'smtp' : 'none';
  return { host, port, user, pass, secure, from, gasUrl, gasSecret, resendKey, brevoKey, smtpConfigured, configured, provider };
}

function getMailProvider() {
  return getMailConfig().provider;
}

function isMailConfigured() {
  return getMailConfig().configured;
}

function isRealRecipientEmail(email) {
  const clean = (email || '').trim().toLowerCase();
  if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return false;
  if (clean.endsWith('@krcc.app') || clean.endsWith('@example.com')) return false;
  return true;
}

function getTransporter(cfg) {
  const key = `${cfg.host}:${cfg.port}:${cfg.secure}:${cfg.user}`;
  if (cachedTransporter && cachedKey === key) return cachedTransporter;
  cachedTransporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    pool: true,
    maxConnections: 2,
    connectionTimeout: 6000,
    greetingTimeout: 6000,
    socketTimeout: 8000,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    ...(cfg.host === '127.0.0.1' || cfg.host === 'localhost'
      ? { tls: { rejectUnauthorized: false } }
      : {}),
  });
  cachedKey = key;
  return cachedTransporter;
}

async function sendViaResend(cfg, { to, subject, html, text }) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: cfg.from,
      to: [to],
      subject,
      html,
      text,
    }),
    signal: AbortSignal.timeout(8000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Resend error (${res.status})`);
  return { sent: true, configured: true, provider: 'resend', messageId: data.id };
}

async function sendViaBrevo(cfg, { to, subject, html, text }) {
  const senderMatch = cfg.from.match(/^(.*)<([^>]+)>$/);
  const sender = senderMatch
    ? { name: senderMatch[1].trim() || 'KRCC Chat', email: senderMatch[2].trim() }
    : { name: 'KRCC Chat', email: cfg.user || cfg.from };
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': cfg.brevoKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender,
      to: [{ email: to }],
      subject,
      htmlContent: html,
      textContent: text,
    }),
    signal: AbortSignal.timeout(8000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Brevo error (${res.status})`);
  return { sent: true, configured: true, provider: 'brevo', messageId: data.messageId };
}

async function sendViaGas(cfg, { to, subject, html, text }) {
  const res = await fetch(cfg.gasUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'follow',
    body: JSON.stringify({
      secret: cfg.gasSecret || undefined,
      to,
      subject,
      html,
      text,
      senderName: 'KRCC Chat',
    }),
    signal: AbortSignal.timeout(10000),
  });
  const raw = await res.text();
  let data = {};
  try { data = JSON.parse(raw); } catch {}
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Apps Script error (${res.status})`);
  }
  return { sent: true, configured: true, provider: 'gas' };
}

async function sendMail({ to, subject, html, text }) {
  const recipient = (to || '').trim().toLowerCase();
  if (!isRealRecipientEmail(recipient)) {
    return { sent: false, configured: isMailConfigured(), skipped: true, error: 'Recipient is not a real email address.' };
  }

  const cfg = getMailConfig();
  if (!cfg.configured) {
    return { sent: false, configured: false, error: 'Email provider (Apps Script/Brevo/Resend/SMTP) is not configured on server.' };
  }

  try {
    if (cfg.gasUrl) {
      return await sendViaGas(cfg, { to: recipient, subject, html, text });
    }
    if (cfg.resendKey) {
      return await sendViaResend(cfg, { to: recipient, subject, html, text });
    }
    if (cfg.brevoKey) {
      return await sendViaBrevo(cfg, { to: recipient, subject, html, text });
    }
    const transporter = getTransporter(cfg);
    const info = await transporter.sendMail({
      from: cfg.from,
      to: recipient, // Strictly sent only to the registered user's email
      subject,
      text,
      html,
    });
    return { sent: true, configured: true, provider: 'smtp', messageId: info.messageId };
  } catch (err) {
    console.error('Mail send failed:', err.message);
    return { sent: false, configured: true, error: err.message };
  }
}

async function sendVerificationOtp(to, name, otp) {
  const subject = 'Verify your KRCC Chat account';
  const text = `Hi ${name || 'there'},\n\nYour KRCC Chat verification code is: ${otp}\nThis code expires in 15 minutes.\n\nIf you did not sign up, you can ignore this email.`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#0f1219;color:#e8eaf0;border-radius:14px;border:1px solid #22293a">
      <h2 style="margin:0 0 10px;color:#00d4ff">KRCC Chat — Email Verification</h2>
      <p style="font-size:14px;color:#c5cad8">Hi <strong>${name || 'there'}</strong>,</p>
      <p style="font-size:14px;color:#c5cad8">Enter the 6-digit code below to verify your Gmail address and activate your account:</p>
      <div style="margin:20px 0;padding:16px;text-align:center;background:#181d29;border-radius:10px;border:1px dashed #00d4ff">
        <span style="font-size:32px;letter-spacing:8px;font-weight:bold;color:#00d4ff">${otp}</span>
      </div>
      <p style="font-size:12px;color:#7c8299">This code expires in 15 minutes. Do not share it with anyone.</p>
    </div>
  `;
  return sendMail({ to, subject, html, text });
}

async function sendPasswordResetOtp(to, name, otp) {
  const subject = 'Reset your KRCC Chat password';
  const text = `Hi ${name || 'there'},\n\nYour KRCC Chat password reset code is: ${otp}\nThis code expires in 15 minutes.\n\nIf you did not request this, ignore this email.`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#0f1219;color:#e8eaf0;border-radius:14px;border:1px solid #22293a">
      <h2 style="margin:0 0 10px;color:#c77dff">KRCC Chat — Password Reset</h2>
      <p style="font-size:14px;color:#c5cad8">Hi <strong>${name || 'there'}</strong>,</p>
      <p style="font-size:14px;color:#c5cad8">Use the 6-digit OTP below to reset your password:</p>
      <div style="margin:20px 0;padding:16px;text-align:center;background:#181d29;border-radius:10px;border:1px dashed #c77dff">
        <span style="font-size:32px;letter-spacing:8px;font-weight:bold;color:#c77dff">${otp}</span>
      </div>
      <p style="font-size:12px;color:#7c8299">This code expires in 15 minutes. If you didn't request a password reset, you can safely ignore this email.</p>
    </div>
  `;
  return sendMail({ to, subject, html, text });
}

async function sendPasswordChangedAlert(to, name, username) {
  const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const subject = 'Security Alert: Your KRCC Chat password was changed';
  const text = `Hi ${name || username},\n\nThe password for your KRCC Chat account (@${username}) was changed on ${when} IST.\n\nIf this wasn't you, reset your password immediately or contact the administrator.`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#0f1219;color:#e8eaf0;border-radius:14px;border:1px solid #22293a">
      <h2 style="margin:0 0 10px;color:#6bcb77">Password Changed Successfully</h2>
      <p style="font-size:14px;color:#c5cad8">Hi <strong>${name || username}</strong>,</p>
      <p style="font-size:14px;color:#c5cad8">Your KRCC Chat password for <strong>@${username}</strong> was just changed on:</p>
      <p style="font-size:13px;background:#181d29;padding:10px 14px;border-radius:8px;color:#e8eaf0"><strong>${when} IST</strong></p>
      <p style="font-size:12px;color:#ff8a8a;margin-top:16px">If you did NOT make this change, please reset your password immediately using "Forgot Password" on the login screen.</p>
    </div>
  `;
  return sendMail({ to, subject, html, text });
}

module.exports = {
  getMailProvider,
  isMailConfigured,
  isRealRecipientEmail,
  sendVerificationOtp,
  sendPasswordResetOtp,
  sendPasswordChangedAlert,
};
