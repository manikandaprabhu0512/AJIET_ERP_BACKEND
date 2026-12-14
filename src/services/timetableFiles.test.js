const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const {uploadTimetable,timetableUrl,deleteTimetable,validateTimetable} = require('./timetableFiles');
const local = require('./localFiles');
let root;
before(async()=>{root=await fs.mkdtemp(path.join(os.tmpdir(),'ajiet-timetable-'));process.env.UPLOAD_DIR=root;});
after(async()=>{if(root && path.basename(root).startsWith('ajiet-timetable-')) await fs.rm(root,{recursive:true,force:true});});
test('PDF timetables round trip on disk with expiring signed links and deletion', async()=>{
 const buffer=Buffer.from('%PDF-1.4 test');
 const asset=await uploadTimetable({mimetype:'application/pdf',buffer},20);
 assert.match(asset.publicId,/^local\/faculty\/timetables\/20\/.+\.pdf$/);
 assert.deepEqual(await local.read(asset.publicId),buffer);
 const url=new URL(timetableUrl(asset));
 const claims=jwt.decode(url.searchParams.get('token'));
 assert.equal(claims.key,asset.publicId);assert.equal(claims.exp-claims.iat,3600);
 await deleteTimetable(asset);
 await assert.rejects(local.read(asset.publicId),{code:'ENOENT'});
});
test('images use the same private local storage',async()=>{
 const asset=await uploadTimetable({mimetype:'image/png',buffer:Buffer.from([137,80,78,71,13,10,26,10])},20);
 assert.equal(asset.resourceType,'image');assert.match(timetableUrl(asset),/api\/uploads\/file\?token=/);
 await deleteTimetable(asset);
});
test('rejects empty, oversized, unsupported and mismatched files',()=>{
 for(const file of [null,{mimetype:'image/png',buffer:Buffer.from('%PDF-')},{mimetype:'application/pdf',buffer:Buffer.alloc(5*1024*1024+1)}]) assert.throws(()=>validateTimetable(file));
});
