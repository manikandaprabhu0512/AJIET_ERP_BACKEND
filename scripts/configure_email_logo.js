const fs = require('node:fs/promises');
const path = require('node:path');
require('dotenv').config();
(async () => {
  const source = path.resolve(process.argv[2] || path.join(__dirname,'../../AJIET-ERP software/src/assets/ajiet-logo.png'));
  const bytes = await fs.readFile(source);
  if (!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw Error('Choose a PNG logo for email compatibility.');
  const root = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname,'../uploads'));
  await fs.mkdir(path.join(root,'branding'),{recursive:true});
  await fs.writeFile(path.join(root,'branding/email-logo.png'),bytes);
  console.log('Local email logo prepared. Set MAIL_LOGO_URL to your public HTTPS backend URL + /uploads/branding/email-logo.png.');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
