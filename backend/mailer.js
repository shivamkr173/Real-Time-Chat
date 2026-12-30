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

function wrapCard(title, accentColor, bodyHtml) {
  return `
    <div style="font-family:Arial,sans-serif;max-width:500px;margin:0 auto;padding:24px;background:#0f1219;color:#e8eaf0;border-radius:14px;border:1px solid #22293a">
      <h2 style="margin:0 0 12px;color:${accentColor}">${title}</h2>
      ${bodyHtml}
      <hr style="border:none;border-top:1px solid #22293a;margin:20px 0 12px"/>
      <p style="font-size:11px;color:#5a6070;margin:0">KRCC Chat · Verified &amp; End-to-End Encrypted</p>
    </div>
  `;
}

async function sendPasswordChangedAlert(to, name, username, resetUrl) {
  const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const subject = 'Security Alert: Your KRCC Chat password was changed';
  const resetLine = resetUrl
    ? `\n\nIf this wasn't you, click here to reset your password immediately:\n${resetUrl}`
    : `\n\nIf this wasn't you, use "Forgot password?" on the login screen immediately.`;
  const text = `Hi ${name || username},\n\nYour KRCC Chat password for @${username} was changed on ${when} IST.${resetLine}`;
  const btnHtml = resetUrl
    ? `<div style="margin:18px 0"><a href="${resetUrl}" style="display:inline-block;background:#ff6b6b;color:#fff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:9px;font-size:14px">If this wasn't you, click here to Reset Password</a></div>
       <p style="font-size:11px;color:#7c8299;word-break:break-all">Or open: <a href="${resetUrl}" style="color:#00d4ff">${resetUrl}</a> (link valid for 30 minutes)</p>`
    : `<p style="font-size:12px;color:#ff8a8a;margin-top:14px">If you did NOT make this change, reset your password immediately using "Forgot password?" on the login screen.</p>`;
  const html = wrapCard(
    'Your Password Was Changed',
    '#6bcb77',
    `<p style="font-size:14px;color:#c5cad8">Hi <strong>${name || username}</strong>,</p>
     <p style="font-size:14px;color:#c5cad8">The password for your KRCC Chat account (<strong>@${username}</strong>) was changed on:</p>
     <p style="font-size:13px;background:#181d29;padding:10px 14px;border-radius:8px;color:#e8eaf0"><strong>${when} IST</strong></p>
     ${btnHtml}`
  );
  return sendMail({ to, subject, html, text });
}

async function sendFriendRequestEmail(to, name, fromUser, appUrl) {
  const subject = `@${fromUser} sent you a friend request on KRCC Chat`;
  const text = `Hi ${name || 'there'},\n\n@${fromUser} sent you a friend request on KRCC Chat. Open the app to accept or reject: ${appUrl || ''}`;
  const html = wrapCard(
    'New Friend Request',
    '#00d4ff',
    `<p style="font-size:14px;color:#c5cad8">Hi <strong>${name || 'there'}</strong>,</p>
     <p style="font-size:14px;color:#c5cad8"><strong>@${fromUser}</strong> sent you a friend request on KRCC Chat. Accept it to unlock E2EE private chats and audio/video calls!</p>
     ${appUrl ? `<div style="margin:16px 0"><a href="${appUrl}" style="display:inline-block;background:#00d4ff;color:#0a0c12;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:9px;font-size:13px">Open KRCC Chat</a></div>` : ''}`
  );
  return sendMail({ to, subject, html, text });
}

async function sendFriendAcceptedEmail(to, name, fromUser, appUrl) {
  const subject = `@${fromUser} accepted your friend request!`;
  const text = `Hi ${name || 'there'},\n\n@${fromUser} accepted your friend request on KRCC Chat. You can now chat privately (E2EE) and make audio/video calls! ${appUrl || ''}`;
  const html = wrapCard(
    'Friend Request Accepted',
    '#6bcb77',
    `<p style="font-size:14px;color:#c5cad8">Hi <strong>${name || 'there'}</strong>,</p>
     <p style="font-size:14px;color:#c5cad8"><strong>@${fromUser}</strong> accepted your friend request! You can now start an End-to-End Encrypted chat or audio/video call.</p>
     ${appUrl ? `<div style="margin:16px 0"><a href="${appUrl}" style="display:inline-block;background:#6bcb77;color:#0a0c12;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:9px;font-size:13px">Start Chatting</a></div>` : ''}`
  );
  return sendMail({ to, subject, html, text });
}

async function sendNewMessageEmail(to, name, fromUser, appUrl) {
  const subject = `New encrypted message from @${fromUser} on KRCC Chat`;
  const text = `Hi ${name || 'there'},\n\nYou received a new End-to-End Encrypted message from @${fromUser} on KRCC Chat. Open the app to read it safely: ${appUrl || ''}`;
  const html = wrapCard(
    'New Encrypted Message',
    '#c77dff',
    `<p style="font-size:14px;color:#c5cad8">Hi <strong>${name || 'there'}</strong>,</p>
     <p style="font-size:14px;color:#c5cad8">You have a new End-to-End Encrypted message from <strong>@${fromUser}</strong>.</p>
     <p style="font-size:12px;color:#7c8299">For your privacy, message content is never included in emails.</p>
     ${appUrl ? `<div style="margin:16px 0"><a href="${appUrl}" style="display:inline-block;background:#c77dff;color:#0a0c12;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:9px;font-size:13px">Open &amp; Read Message</a></div>` : ''}`
  );
  return sendMail({ to, subject, html, text });
}

async function sendProfileUpdatedEmail(to, name, username, changedFields, appUrl) {
  const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const list = changedFields?.length ? changedFields.join(', ') : 'profile details';
  const subject = 'Your KRCC Chat profile was updated';
  const text = `Hi ${name || username},\n\nYour KRCC Chat profile (@${username}) was updated (${list}) on ${when} IST.\nIf this wasn't you, secure your account immediately: ${appUrl || ''}`;
  const html = wrapCard(
    'Profile Updated',
    '#00d4ff',
    `<p style="font-size:14px;color:#c5cad8">Hi <strong>${name || username}</strong>,</p>
     <p style="font-size:14px;color:#c5cad8">Your profile (<strong>@${username}</strong>) was just updated on <strong>${when} IST</strong>.</p>
     <p style="font-size:13px;background:#181d29;padding:10px 14px;border-radius:8px;color:#e8eaf0">Updated fields: <strong>${list}</strong></p>
     <p style="font-size:12px;color:#7c8299">If you didn't make this change, check your Active Sessions and change your password.</p>
     ${appUrl ? `<div style="margin:14px 0"><a href="${appUrl}" style="display:inline-block;background:#00d4ff;color:#0a0c12;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:9px;font-size:13px">Review Account</a></div>` : ''}`
  );
  return sendMail({ to, subject, html, text });
}

async function sendAccountStatusEmail(to, name, username, title, details, appUrl) {
  const subject = `KRCC Chat Account Update: ${title}`;
  const text = `Hi ${name || username},\n\n${details}\n${appUrl || ''}`;
  const html = wrapCard(
    title,
    '#ffd93d',
    `<p style="font-size:14px;color:#c5cad8">Hi <strong>${name || username}</strong>,</p>
     <p style="font-size:14px;color:#c5cad8">${details}</p>
     ${appUrl ? `<div style="margin:14px 0"><a href="${appUrl}" style="display:inline-block;background:#ffd93d;color:#0a0c12;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:9px;font-size:13px">Open KRCC Chat</a></div>` : ''}`
  );
  return sendMail({ to, subject, html, text });
}

async function sendTwoFactorOtp(to, name, otp, purpose = 'login') {
  const titles = {
    login: 'Your KRCC Chat 2FA login code',
    enable: 'Enable 2FA on your KRCC Chat account',
    disable: 'Confirm disabling 2FA on KRCC Chat',
    codes: 'Regenerate 2FA backup codes — KRCC Chat',
  };
  const descriptions = {
    login: 'Enter this 6-digit verification code to finish signing in to your account:',
    enable: 'Enter this 6-digit code in Settings to turn on Two-Factor Authentication (2FA):',
    disable: 'Enter this 6-digit code to confirm turning off Two-Factor Authentication:',
    codes: 'Enter this 6-digit code to generate a fresh set of 2FA recovery backup codes:',
  };
  const subject = titles[purpose] || titles.login;
  const desc = descriptions[purpose] || descriptions.login;
  const text = `Hi ${name || 'there'},\n\n${desc}\n\nCode: ${otp}\n\nThis code expires in 10 minutes. Never share it with anyone.`;
  const html = wrapCard(
    'KRCC Chat — Two-Factor Verification',
    '#2dd4bf',
    `<p style="font-size:14px;color:#cbd2dc">Hi <strong>${name || 'there'}</strong>,</p>
     <p style="font-size:14px;color:#cbd2dc">${desc}</p>
     <div style="margin:20px 0;padding:16px;text-align:center;background:#181c24;border-radius:10px;border:1px dashed #2dd4bf">
       <span style="font-size:32px;letter-spacing:8px;font-weight:bold;color:#2dd4bf">${otp}</span>
     </div>
     <p style="font-size:12px;color:#949eb0">This code expires in 10 minutes. If you didn&apos;t request this, change your password right away.</p>`
  );
  return sendMail({ to, subject, html, text });
}

module.exports = {
  getMailProvider,
  isMailConfigured,
  isRealRecipientEmail,
  sendVerificationOtp,
  sendPasswordResetOtp,
  sendPasswordChangedAlert,
  sendFriendRequestEmail,
  sendFriendAcceptedEmail,
  sendNewMessageEmail,
  sendProfileUpdatedEmail,
  sendAccountStatusEmail,
  sendTwoFactorOtp,
};
