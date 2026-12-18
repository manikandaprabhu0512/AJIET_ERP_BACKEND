const {test}=require('node:test');const assert=require('node:assert/strict');
const {createMobileVerification}=require('./mobileVerification');
test('profile verification binds OTP to current mobile, expires and persists verified status',async()=>{
 let time=1000000,row,mobile='9876543210',code;
 const query=async(sql,args=[])=>{
  if(sql.startsWith('CREATE'))return [{}];
  if(sql.startsWith('SELECT mobile'))return [[{mobile}]];
  if(sql.startsWith('SELECT'))return [row?[{...row}]:[]];
  if(sql.startsWith('INSERT IGNORE')){row ||= {username:args[0],mobile:args[1],is_mobile_verified:0};return [{}];}
  if(sql.includes('VALUES (?, ?, TRUE)')){row={...row,mobile:args[1],is_mobile_verified:1,otp_hash:null};return [{}];}
  if(sql.includes('SET attempts')){row.attempts++;return [{}];}
  if(sql.startsWith('UPDATE')){const [mobile,otp_hash,expires_at,sent_at,window_start,sends]=args;row={...row,mobile,otp_hash,expires_at,sent_at,window_start,sends,attempts:0,is_mobile_verified:0};return [{}];}
  throw Error(sql);
 };
 const db={query,getConnection:async()=>({query,beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release(){}})};
 const service=createMobileVerification(db,async(_,otp)=>{code=otp;},()=>time),user={role:'student',username:'4JK25EC099'};
 assert.equal((await service.status(user)).verified,false);
 await service.send(user);await assert.rejects(service.verify(user,'bad'),/Incorrect/);
 await service.verify(user,code);assert.equal((await service.status(user)).verified,true);
 mobile='9876543211';assert.equal((await service.status(user)).verified,false);
 time+=60001;await service.send(user);time+=300001;
 await assert.rejects(service.verify(user,code),/expired/);
 await assert.rejects(service.send({role:'hod',username:'HODXY'}),{status:403});
});
