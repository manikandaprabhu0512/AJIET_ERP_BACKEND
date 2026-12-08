const nodemailer = require('nodemailer');

async function sendFirstLoginOtp(email, otp) {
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
  try {
    await transport.sendMail({
      from: process.env.SMTP_FROM || `AJIET ERP <${user}>`,
      to: email,
      subject: 'AJIET ERP — First login verification code',
      text: `Your AJIET ERP first login verification code is ${otp}.\n\nThis code expires in 5 minutes. Do not share it with anyone. If you did not request this code, ignore this email.`,
    });
  } catch {
    const error = new Error('Unable to send the verification email. Please try again later or contact the administrator.');
    error.status = 503;
    throw error;
  } finally { transport.close(); }
}

module.exports = { sendFirstLoginOtp };
