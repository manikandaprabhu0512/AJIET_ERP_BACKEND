const {test}=require('node:test');
const assert=require('node:assert/strict');
const {resolveMailLogoUrl}=require('./otpMailer');
const {otpEmailTemplate}=require('./otpEmailTemplate');
test('local or invalid logo configuration cannot block OTP template generation',()=>{
 for(const value of ['', 'http://localhost:5000/uploads/branding/email-logo.png', 'https://localhost/logo.png', 'invalid-url']){
  const logoUrl=resolveMailLogoUrl(value);
  assert.equal(logoUrl,'');
  const result=otpEmailTemplate('123456',{username:'TEST',logoUrl});
  assert.match(result.html,/123456/);
  assert.match(result.html,/AJIET/);
 }
});
test('public HTTPS logos remain supported without Cloudinary',()=>{
 assert.equal(resolveMailLogoUrl('https://erp.ajiet.edu.in/uploads/branding/email-logo.png'),'https://erp.ajiet.edu.in/uploads/branding/email-logo.png');
});
