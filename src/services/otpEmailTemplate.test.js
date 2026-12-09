const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const nodemailer = require('nodemailer');
const template = require('./otpEmailTemplate');
const { otpEmailTemplate } = template;

const details = { username: 'HODDUMMY', recipientEmail: 'recipient@example.com', loginUrl: 'https://erp.example.com/login', logoUrl: 'https://cdn.example.com/ajiet-logo.png' };

test('minimal email includes personalized greeting, OTP, logo/address footer and login link in HTML and text', () => {
  const email = otpEmailTemplate('012345', details);
  for (const content of [email.html, email.text]) {
    assert.match(content.replace(/<[^>]*>/g, ''), /Hi, HODDUMMY,/);
    assert.match(content, /012345/);
    assert.match(content, /5 minutes/);
    assert.match(content, /recipient@example.com/);
    assert.match(content, /intended for HODDUMMY/);
    assert.match(content, /https:\/\/erp\.example\.com\/login/);
    assert.match(content, /Kottara Chowki/);
  }
  assert.ok(email.html.includes(`src="${details.logoUrl}"`));
  assert.ok(!email.html.includes("cid:"));
  assert.ok(!email.html.includes('background:#042d57'));
});

test('template escapes account data and rejects invalid OTPs and unsafe login URLs', () => {
  assert.throws(() => otpEmailTemplate('<script>', details));
  assert.throws(() => otpEmailTemplate('123456', { ...details, loginUrl: 'javascript:alert(1)' }));
  assert.throws(() => otpEmailTemplate('123456', { ...details, loginUrl: 'https://user:password@example.com/login' }));
  assert.throws(() => otpEmailTemplate('123456', { ...details, logoUrl: 'javascript:alert(1)' }));
  const email = otpEmailTemplate('123456', { ...details, username: '<script>alert(1)</script>' });
  assert.ok(!email.html.includes('<script>'));
  assert.ok(email.html.includes('&lt;script&gt;'));
});

function loadMailer(transport, from = 'AJIET ERP <sender@gmail.com>', display = 'AJIET ERP System') {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'otpMailer.js'), 'utf8'), {
    module, URL, __dirname,
    process: { env: { SMTP_USER: 'sender@gmail.com', SMTP_PASS: 'test-app-password', SMTP_FROM: from, MAIL_FROM_NAME: display, CLIENT_URL: 'https://erp.example.com', MAIL_LOGO_URL: details.logoUrl } },
    require: name => name === 'nodemailer' ? { createTransport: () => transport } : name === './otpEmailTemplate' ? template : require(name),
  });
  return module.exports;
}

test('sender stays clean and mailer supplies actual recipient, username, application URL and linked logo without attachments', async () => {
  for (const [from, display] of [['sender@gmail.com', 'AJIET ERP System'], ['AJIET ERP <sender@gmail.com>', 'AJIET ERP System'], ['AJIET ERP', 'AJIET ERP System'], ['sender@gmail.com', 'AJIET ERP System <AJIET ERP>']]) {
    let sent;
    const mailer = loadMailer({ sendMail: async options => { sent = options; }, close() {} }, from, display);
    await mailer.sendFirstLoginOtp(details.recipientEmail, '012345', { username: details.username });
    assert.equal(sent.from.name, 'AJIET ERP System'); assert.equal(sent.from.address, 'sender@gmail.com');
    assert.ok(sent.html.replace(/<[^>]*>/g, '').includes('Hi, HODDUMMY,'));
    assert.ok(sent.html.includes('https://erp.example.com/login'));
    assert.equal(sent.attachments, undefined);
    assert.ok(sent.html.includes(details.logoUrl));
  }
});

test('Nodemailer builds an attachment-free email with a hosted logo without network delivery', async () => {
  const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
  let generated;
  const mailer = loadMailer({ sendMail: async options => { generated = (await transport.sendMail(options)).message.toString(); }, close() { transport.close(); } });
  await mailer.sendFirstLoginOtp(details.recipientEmail, '012345', { username: details.username });
  assert.match(generated, /multipart\/alternative/);
  assert.doesNotMatch(generated, /multipart\/related/);
  assert.doesNotMatch(generated, /Content-ID:/);
  assert.doesNotMatch(generated, /Content-Disposition: (inline|attachment)/);
  assert.match(generated, /From: AJIET ERP System <sender@gmail.com>/);
});
