const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const cloudinary = require('cloudinary').v2;
require('dotenv').config();

(async () => {
  const source = path.resolve(process.argv[2] || path.join(__dirname, '../../AJIET-ERP software/src/assets/ajiet-logo.svg'));
  const svg = fs.readFileSync(source);
  if (!svg.subarray(0, 2000).toString().includes('<svg')) throw new Error('Choose the AJIET SVG logo.');
  const { cloudinary_cloud_name, cloudinary_api_key, cloudinary_api_secret } = process.env;
  if (!cloudinary_cloud_name || !cloudinary_api_key || !cloudinary_api_secret) throw new Error('Cloudinary configuration is required.');
  cloudinary.config({ cloud_name: cloudinary_cloud_name, api_key: cloudinary_api_key, api_secret: cloudinary_api_secret, secure: true });
  const hash = createHash('sha256').update(svg).digest('hex').slice(0, 16);
  const asset = await cloudinary.uploader.upload(source, {
    public_id: `ajiet-erp/branding/email-logo-${hash}`, resource_type: 'image',
    type: 'upload', overwrite: false, timeout: 30000,
  });
  // Keep the supplied SVG as the source; serve a small PNG for email compatibility.
  const logoUrl = cloudinary.url(asset.public_id, { secure: true, type: 'upload', format: 'png', width: 160, crop: 'fit' });
  const response = await fetch(logoUrl, { signal: AbortSignal.timeout(20000) });
  if (!response.ok || !response.headers.get('content-type')?.includes('image/png')) throw new Error('The email logo could not be verified.');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error('The hosted logo is not a valid PNG rendering.');
  for (const filename of ['.env', '.env.example']) {
    let env = fs.existsSync(filename) ? fs.readFileSync(filename, 'utf8') : '';
    const setting = `MAIL_LOGO_URL=${logoUrl}`;
    env = /^MAIL_LOGO_URL\s*=/m.test(env) ? env.replace(/^MAIL_LOGO_URL\s*=.*$/m, setting) : `${env.trimEnd()}\n${setting}\n`;
    fs.writeFileSync(filename, env);
  }
  console.log(`SVG logo hosted and MAIL_LOGO_URL configured. Email rendering verified (${bytes.length} bytes). No email was sent.`);
})().catch(error => { console.error('Email logo setup failed:', error.http_code || error.code || error.message); process.exitCode = 1; });
