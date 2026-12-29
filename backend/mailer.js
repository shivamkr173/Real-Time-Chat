const nodemailer = require('nodemailer');

function getMailConfig() {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER || '';
  const pass = process.env.SMTP_PASS || '';
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465;
  const from = process.env.EMAIL_FROM || (user ? `KRCC Chat <${user}>` : 'KRCC Chat <no-reply@krcc.app>');
  const configured = Boolean(user && pass);
  return { host, port, user, pass, secure, from, configured };
}

function isMailConfigured() {
  return getMailConfig().configured;
}

function createTransport() {
  const cfg = getMailConfig();
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    ...(cfg.host === '127.0.0.1' || cfg.host === 'localhost'
      ? { tls: { rejectUnauthorized: false } }
      : {}),
  });
}

async function sendMail({ to, subject, html, text }) {
  const cfg = getMailConfig();
  if (!cfg.configured) {
    return { sent: false, configured: false, error: 'SMTP_USER/SMTP_PASS not configured on server.' };
  }
  try {
    const transporter = createTransport();
    const info = await transporter.sendMail({
      from: cfg.from,
      to,
      subject,
      text,
      html,
    });
    return { sent: true, configured: true, messageId: info.messageId };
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
  isMailConfigured,
  sendVerificationOtp,
  sendPasswordResetOtp,
  sendPasswordChangedAlert,
};
