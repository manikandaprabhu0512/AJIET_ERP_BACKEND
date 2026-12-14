const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const express=require('express');
const jwt=require('jsonwebtoken');
const {EventEmitter}=require('node:events');
const local=require('./localFiles');
let root,server,origin;
before(async()=>{
 root=await fs.mkdtemp(path.join(os.tmpdir(),'ajiet-private-'));
 process.env.UPLOAD_DIR=root;process.env.JWT_SECRET='test-storage-secret';
 const app=express();app.get('/api/uploads/file',local.serve);
 server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
 origin=`http://127.0.0.1:${server.address().port}`;
});
after(async()=>{if(server) await new Promise(resolve=>server.close(resolve));if(root && path.basename(root).startsWith('ajiet-private-'))await fs.rm(root,{recursive:true,force:true});});
test('private bytes require a valid expiring file capability and preserve MIME',async()=>{
 const key=await local.save(Buffer.from('%PDF-1.4 test'),'faculty/documents','application/pdf');
 const signed=new URL(local.url(key));
 const response=await fetch(origin+signed.pathname+signed.search);
 assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/application\/pdf/);
 assert.equal(await response.text(),'%PDF-1.4 test');
 assert.equal((await fetch(origin+'/api/uploads/file')).status,401);
 const expired=jwt.sign({key,purpose:'local-upload'},process.env.JWT_SECRET,{expiresIn:-1});
 assert.equal((await fetch(origin+'/api/uploads/file?token='+expired)).status,401);
 const tampered=signed.searchParams.get('token').slice(0,-4)+'xxxx';
 assert.equal((await fetch(origin+'/api/uploads/file?token='+tampered)).status,401);
});
test('rejects path traversal even in correctly signed claims',async()=>{
 for(const key of ['local/../.env','local/a/../../secret','local/a/./secret','C:/secret','local/..\\secret'])assert.throws(()=>local.resolve(key));
 const token=jwt.sign({key:'local/../.env',purpose:'local-upload'},process.env.JWT_SECRET);
 assert.equal((await fetch(origin+'/api/uploads/file?token='+token)).status,401);
});
test('data URL attachments use path-only references and retain their decoded bytes',async()=>{
 const request={localUploads:[]};
 const key=await local.saveDataUrl('data:image/png;base64,aGVsbG8=','faculty/achievements',request);
 assert.match(key,/^local\//);assert.deepEqual(request.localUploads,[key]);
 assert.equal(await local.dataUrl(key),'data:image/png;base64,aGVsbG8=');
});
test('failed requests clean new files without deleting saved files',async()=>{
 const req={},res=new EventEmitter();res.statusCode=500;
 local.cleanupFailedUploads(req,res,()=>{});
 const key=await local.saveDataUrl('data:image/png;base64,aGVsbG8=','faculty/achievements',req);
 res.emit('finish');await new Promise(resolve=>setTimeout(resolve,30));
 await assert.rejects(local.read(key),{code:'ENOENT'});
});
