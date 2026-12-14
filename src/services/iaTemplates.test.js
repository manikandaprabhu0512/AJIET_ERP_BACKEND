const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const Zip=require('pizzip');const {DOMParser}=require('@xmldom/xmldom');const {buildIaTemplate,KINDS}=require('./iaTemplates');const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
for(const kind of KINDS)test(`${kind}: fills subject/IA, removes reference content and preserves institutional assets`,()=>{
 for(const ia of ['IA1','IA2']){
  const zip=new Zip(buildIaTemplate(kind,{subject_code:'25EC33',subject_name:'Networks & Protocols',semester:3,academic_year:'2026-27',credits:4,subject_category:'IPCC'},ia));
  const xml=zip.file('word/document.xml').asText();const root=new DOMParser().parseFromString(xml,'application/xml');
  const text=Array.from(root.getElementsByTagNameNS(W,'t')).map(n=>n.textContent).join(' ');
  assert.match(text,/25EC33/);assert.match(text,/Networks & Protocols/);
  assert.doesNotMatch(text,/18ME751|Energy and Environment|ENERGY AND ENVIRONMENT|October 2025|90 Minutes|40\/100|20\/100|60\/100|Define Energy|primary energy|26-10-2023|L2/);
  if(kind==='assessment'){assert.match(text,/2026-27/);assert.match(text,/IPCC/);assert.match(text,/IA Test:/);}
  else assert.ok(text.includes(`Third Semester B.E. CIE Test-${ia.slice(-1)}`));
  const original=new Zip(fs.readFileSync(path.join(__dirname,'../../templates/ia',kind+'.docx')));
  for(const name of Object.keys(original.files).filter(n=>/^word\/(media\/|header|footer)/.test(n)))assert.deepEqual(zip.file(name)?.asUint8Array(),original.file(name)?.asUint8Array());
 }
});
test('template inputs reject arbitrary file paths and unknown IAs',()=>{assert.throws(()=>buildIaTemplate('../secret',{},'IA1'));assert.throws(()=>buildIaTemplate('scheme',{},'IA3'));});
