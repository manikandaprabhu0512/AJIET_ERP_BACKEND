const nodemailer = require('nodemailer');
const { otpEmailTemplate } = require('./otpEmailTemplate');

function resolveMailLogoUrl(value = '') {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password ||
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return '';
    return url.href;
  } catch { return ''; }
}

async function sendFirstLoginOtp(email, otp, { username = 'AJIET user' } = {}) {
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!user || !pass || /replace|your[-_]|example/i.test(`${user} ${pass}`)) {
    const error = new Error('Email delivery is not configured. Please contact the administrator.');
    error.status = 503;
    throw error;
  }
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: (process.env.SMTP_SECURE || 'true') === 'true',
    auth: { user, pass },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    logger: false, debug: false,
  });
  const configuredFrom = process.env.SMTP_FROM || user;
  const parsedAddress = (configuredFrom.match(/<([^<>]+)>/)?.[1] || configuredFrom).trim();
  const fromAddress = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(parsedAddress) ? parsedAddress : user;
  const senderName = (process.env.MAIL_FROM_NAME || 'AJIET ERP System').replace(/\s*<[^>]*>/g, '').trim() || 'AJIET ERP System';
  try {
    await transport.sendMail({
      from: {
        name: senderName,
        address: fromAddress,
      },
      to: email,
      ...otpEmailTemplate(otp, {
        username,
        recipientEmail: email,
        loginUrl: new URL('/login', process.env.CLIENT_URL || 'http://localhost:5174').href,
        logoUrl: resolveMailLogoUrl(process.env.MAIL_LOGO_URL),
      }),
    });
  } catch (cause) {
    // Log diagnostic codes only: SMTP messages can contain account addresses.
    console.error('OTP email delivery failed:', {
      code: /^[A-Z0-9_]+$/.test(cause.code || '') ? cause.code : 'EMAIL_DELIVERY_ERROR',
      responseCode: Number(cause.responseCode) || undefined,
    });
    const error = new Error('Unable to send the verification email. Please try again later or contact the administrator.');
    error.status = 503;
    throw error;
  } finally { transport.close(); }
}

module.exports = { sendFirstLoginOtp, resolveMailLogoUrl };
