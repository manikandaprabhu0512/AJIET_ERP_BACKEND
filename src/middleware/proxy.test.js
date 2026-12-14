const {test}=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {rateLimit}=require('express-rate-limit');
const {configureProxy}=require('../config/proxy');
test('Render trusts one proxy, direct development trusts none, explicit hop counts are validated',()=>{
 for(const [env,expected] of [[{},false],[{RENDER:'true'},1],[{RENDER:'true',TRUST_PROXY_HOPS:'0'},false],[{TRUST_PROXY_HOPS:'2'},2]]){
  const app=express();configureProxy(app,env);assert.equal(app.get('trust proxy'),expected);
 }
 for(const value of ['true','-1','abc','11'])assert.throws(()=>configureProxy(express(),{TRUST_PROXY_HOPS:value}));
});
test('proxy clients have separate rate-limit buckets; forged leftmost addresses do not bypass limits',async t=>{
 const app=express();configureProxy(app,{RENDER:'true'});
 app.use(rateLimit({windowMs:60000,limit:1}));
 app.get('/',(req,res)=>res.json({ip:req.ip}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url=`http://127.0.0.1:${server.address().port}/`;
 const request=ip=>fetch(url,{headers:{'X-Forwarded-For':ip}});
 assert.equal((await request('198.51.100.1')).status,200);
 assert.equal((await request('198.51.100.2')).status,200);
 assert.equal((await request('203.0.113.5, 198.51.100.1')).status,429);
});
