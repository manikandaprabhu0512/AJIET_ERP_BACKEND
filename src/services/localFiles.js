const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const root = () => path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads'));
const types = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'application/pdf': '.pdf', 'application/msword': '.doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx', 'text/plain': '.txt' };
function resolve(key) {
  if (typeof key !== 'string' || !/^local\/[a-zA-Z0-9_./-]+$/.test(key) || key.split('/').some(x => x === '..' || x === '.')) throw Object.assign(Error('Invalid local file reference.'), { status: 400 });
  const file = path.resolve(root(), key.slice(6));
  if (!file.startsWith(root() + path.sep)) throw Error('Invalid upload path.');
  return file;
}
async function save(buffer, folder, mime) {
  if (!types[mime] || !Buffer.isBuffer(buffer) || !buffer.length) throw Object.assign(Error('Unsupported or empty upload.'), {status:400});
  const key = `local/${folder}/${randomUUID()}${types[mime]}`;
  const file = resolve(key);
  await fs.mkdir(path.dirname(file), {recursive:true});
  try { await fs.writeFile(file, buffer, {flag:'wx', mode:0o600}); }
  catch (error) { if(error.code !== 'EEXIST') await fs.unlink(file).catch(() => {}); throw error; }
  return key;
}
const read = key => fs.readFile(resolve(key));
async function remove(key) {
  if (!key?.startsWith('local/')) return;
  try { await fs.unlink(resolve(key)); } catch(e) { if(e.code !== 'ENOENT') throw e; }
}
function secret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') throw Error('JWT_SECRET must be configured.');
  return 'ajiet_super_secret_jwt_key_2026_secure';
}
function url(key, attachment = false, expiresIn = '1h') {
  if (!key?.startsWith('local/')) return null;
  resolve(key);
  const token = jwt.sign({key, attachment, purpose:'local-upload'}, secret(), {expiresIn});
  const base = (process.env.PUBLIC_API_URL || `http://localhost:${process.env.PORT || 5000}`).replace(/\/$/, '');
  return `${base}/api/uploads/file?token=${encodeURIComponent(token)}`;
}
function serve(req,res) {
  try {
    const claim = jwt.verify(req.query.token, secret(), {algorithms:['HS256']});
    if (claim.purpose !== 'local-upload') throw Error('Invalid file token.');
    const file = resolve(claim.key);
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    if (claim.attachment) res.attachment(path.basename(file));
    res.sendFile(file, error => { if(error && !res.headersSent) res.status(error.code === 'ENOENT' ? 404 : 500).json({message:'File unavailable.'}); });
  } catch { res.status(401).json({message:'File link is invalid or expired. Refresh the page.'}); }
}
function cleanupFailedUploads(req,res,next) {
  req.localUploads = [];
  const cleanup = () => Promise.allSettled(req.localUploads.map(remove)).catch(() => {});
  res.on('finish', () => { if(res.statusCode >= 400) cleanup(); });
  res.on('close', () => { if(!res.writableFinished) cleanup(); });
  next();
}
async function saveDataUrl(dataUrl, folder, req) {
  const match = /^data:([^;]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw Object.assign(Error('Invalid file data.'), {status:400});
  const key = await save(Buffer.from(match[2], 'base64'), folder, match[1]);
  req?.localUploads?.push(key);
  return key;
}
async function dataUrl(key) {
  if (!key?.startsWith('local/')) return key || '';
  const mime = Object.entries(types).find(([,ext]) => ext === path.extname(key))?.[0];
  return `data:${mime};base64,${(await read(key)).toString('base64')}`;
}
module.exports = {root, save, read, remove, url, serve, resolve, saveDataUrl, dataUrl, cleanupFailedUploads};
