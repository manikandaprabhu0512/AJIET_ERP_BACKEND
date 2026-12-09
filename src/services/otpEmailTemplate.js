const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const COLLEGE = 'A. J. Institute of Engineering & Technology';
const ADDRESS = 'NH-66, Kottara Chowki, Mangaluru - 575006, Karnataka, India';

function otpEmailTemplate(otp, { username = 'AJIET user', recipientEmail = '', loginUrl = 'http://localhost:5174/login', logoUrl = '' } = {}) {
  if (!/^\d{6}$/.test(String(otp))) throw new Error('A six-digit verification code is required.');
  const url = new URL(loginUrl);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('A valid application login URL is required.');
  const name = escapeHtml(username);
  const recipient = escapeHtml(recipientEmail);
  if (logoUrl) {
    const image = new URL(logoUrl);
    if (image.protocol !== 'https:' || image.username || image.password) throw new Error('The email logo requires a public HTTPS URL.');
  }
  const logo = logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="AJIET" width="40" style="display:block;width:40px;height:auto;border:0;">` : '<strong style="font-size:11px;color:#173b5e;">AJIET</strong>';
  return {
    subject: 'AJIET ERP - First login verification code',
    text: `Hi, ${username},\n\nWelcome to ${COLLEGE}.\n\nYour AJIET ERP first login verification code to set your password:\n\n${otp}\n\nThis code expires in 5 minutes. Do not share it with anyone.\n\nIf you did not request this code, ignore this email.\n\nFrom\nAJIET\n${ADDRESS}\n\nThis email was sent to ${recipientEmail} and intended for ${username}. Not your profile? Log in to your account: ${url.href}`,
    html: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AJIET ERP verification code</title></head>
<body style="margin:0;padding:0;background:#ffffff;color:#263449;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 22px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
      <tr><td style="padding:0 0 17px;border-bottom:1px solid #e6ebf1;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:14px;font-weight:700;letter-spacing:1px;color:#123e63;">AJIET <span style="font-weight:400;color:#8392a3;">ERP</span></td><td align="right" style="font-size:10px;font-weight:600;letter-spacing:1px;color:#8392a3;">ACCOUNT VERIFICATION</td></tr></table></td></tr>
      <tr><td style="padding:25px 0 12px;font-size:15px;line-height:1.6;">Hi, <strong style="font-weight:600;">${name}</strong>,</td></tr>
      <tr><td style="padding:0 0 6px;font-size:26px;font-weight:700;line-height:1.3;letter-spacing:-0.5px;color:#142e4a;">Welcome to AJIET.</td></tr>
      <tr><td style="padding:0 0 24px;font-size:13px;line-height:1.6;color:#708096;">${escapeHtml(COLLEGE)}</td></tr>
      <tr><td style="padding:0 0 18px;font-size:15px;line-height:1.7;color:#526176;">Your AJIET ERP first login verification code to set your password:</td></tr>
      <tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:320px;"><tr><td style="padding:17px 22px;background:#f3f7fb;border-left:3px solid #346b95;border-radius:0 6px 6px 0;"><div style="margin:0 0 8px;font-size:10px;font-weight:600;letter-spacing:1.3px;color:#70859b;">VERIFICATION CODE</div><div style="font-size:36px;font-weight:700;line-height:1.2;letter-spacing:7px;color:#173b5e;">${otp}</div></td></tr></table></td></tr>
      <tr><td style="padding:12px 0 23px;font-size:12px;line-height:1.6;color:#758397;">Expires in <strong style="color:#4b6077;">5 minutes</strong>. Do not share this code.</td></tr>
      <tr><td style="padding:0 0 26px;font-size:13px;line-height:1.7;color:#758397;">If you did not request this code, ignore this email.</td></tr>
      <tr><td style="padding:20px 0 18px;border-top:1px solid #e6ebf1;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="54" valign="middle" style="padding-right:14px;">${logo}</td><td valign="middle" style="font-size:12px;line-height:1.7;color:#8793a3;"><span style="font-size:10px;">From</span><br><strong style="font-size:12px;font-weight:600;color:#536a82;">${escapeHtml(COLLEGE)}</strong><br>${escapeHtml(ADDRESS)}</td></tr></table></td></tr>
      <tr><td style="font-size:11px;line-height:1.8;color:#8793a3;">This email was sent to <span style="color:#637a92;">${recipient}</span> and intended for ${name}.<br>Not your profile? <a href="${escapeHtml(url.href)}" style="color:#346b95;text-decoration:underline;">Log in to your account</a>.</td></tr>
    </table>
  </td></tr></table>
</body></html>`,
  };
}

module.exports = { otpEmailTemplate };
