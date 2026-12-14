// Run before restarting the application with local storage. Dry run is default.
require('dotenv').config();
const db = require('../src/config/db');
const local = require('../src/services/localFiles');
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const apply = process.argv.includes('--apply');
let cloud;
function legacyCloud() {
  if (!cloud) {
    try { cloud = require('cloudinary').v2; } catch { throw Error('For this one-time migration install: npm install --no-save --package-lock=false cloudinary'); }
    cloud.config({cloud_name:process.env.cloudinary_cloud_name, api_key:process.env.cloudinary_api_key, api_secret:process.env.cloudinary_api_secret, secure:true});
  }
  return cloud;
}
async function convert(value, hint) {
  if(value.startsWith('data:')) return local.saveDataUrl(value, 'migrated/achievements');
  let asset;
  try { asset = JSON.parse(value); } catch {}
  const id = asset?.publicId || value;
  if(id.startsWith('local/')) return null;
  if(value.startsWith('http') && !value.includes('res.cloudinary.com/')) return null;
  const c = legacyCloud();
  const resourceType = asset?.resourceType || hint || 'image';
  const metadata = await c.api.resource(id, {resource_type:resourceType, type:'authenticated'});
  const url = resourceType === 'raw'
    ? c.utils.private_download_url(id, '', {resource_type:'raw',type:'authenticated',expires_at:Math.floor(Date.now()/1000)+300})
    : c.url(id,{resource_type:'image',type:'authenticated',format:metadata.format,sign_url:true,secure:true});
  const response = await fetch(url,{signal:AbortSignal.timeout(60000)});
  if(!response.ok) throw Error('Unable to retrieve legacy file. Original reference retained.');
  const buffer = Buffer.from(await response.arrayBuffer());
  const ext = (id.split('.').pop() || '').toLowerCase();
  const mime = resourceType === 'image' ? (metadata.format === 'jpg' ? 'image/jpeg' : `image/${metadata.format}`)
    : ext === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : ext === 'txt' ? 'text/plain' : 'application/pdf';
  const key = await local.save(buffer,'migrated/files',mime);
  if(createHash('sha256').update(await local.read(key)).digest('hex') !== createHash('sha256').update(buffer).digest('hex')) throw Error('Local file verification failed.');
  return asset ? JSON.stringify({...asset,publicId:key}) : key;
}
(async()=>{
  const tables = ['student_profiles','faculty_profiles','hod_profiles','faculty_timetables','student_extracurricular_activities','cis_sources','cis_submissions','faculty_publications','faculty_patents','faculty_funding','faculty_research','faculty_awards','faculty_university_responsibilities'];
  const columns = ['profile_photo_public_id','signature_public_id','public_id','certificate_url','asset_json','document_data'];
  const backup = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname,'../uploads'), '.migration');
  let total=0;
  if(apply) await fs.mkdir(backup,{recursive:true});
  for(const table of tables) {
    const [available] = await db.query('SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?',[table]);
    if(!available.length) continue;
    const [keys] = await db.query(`SHOW KEYS FROM ${table} WHERE Key_name='PRIMARY'`);
    const pk = keys.sort((a,b)=>a.Seq_in_index-b.Seq_in_index).map(k=>k.Column_name);
    if(!pk.length) throw Error(`Expected primary key in ${table}`);
    for(const column of columns.filter(c=>available.some(a=>a.COLUMN_NAME===c))) {
      const [rows] = await db.query(`SELECT ${pk.map((k,i)=>`${k} AS pk${i}`).join(', ')}, ${column} AS old_value ${table==='faculty_timetables'?', resource_type':''} FROM ${table} WHERE ${column} IS NOT NULL AND ${column} <> ''`);
      for(const row of rows) {
        if(row.old_value.startsWith('local/') || /"publicId"\s*:\s*"local\//.test(row.old_value)) continue;
        total++;
        if(!apply) continue;
        const converted = await convert(row.old_value, row.resource_type);
        if(!converted) continue;
        // Persist rollback information before changing a database reference.
        const ids=pk.map((_,i)=>row[`pk${i}`]);
        const name = `${table}-${column}-${ids.map(String).join('_').replace(/[^a-zA-Z0-9_-]/g,'_')}.json`;
        await fs.writeFile(path.join(backup,name),JSON.stringify({table,column,pk,id:ids,original:row.old_value,local:converted}),{flag:'wx',mode:0o600}).catch(e=>{if(e.code!=='EEXIST')throw e;});
        const [result] = await db.query(`UPDATE ${table} SET ${column}=? WHERE ${pk.map(k=>`${k}=?`).join(' AND ')} AND ${column}=?`,[converted,...ids,row.old_value]);
        if(result.affectedRows !== 1) throw Error('Record changed during migration; rerun with application stopped.');
      }
    }
  }
  console.log(`${apply?'Migrated':'Found'} ${total} legacy file references. Cloud originals were not deleted.`);
})().catch(e=>{ console.error('Migration stopped:',e.message);process.exitCode=1; }).finally(()=>db.end());
