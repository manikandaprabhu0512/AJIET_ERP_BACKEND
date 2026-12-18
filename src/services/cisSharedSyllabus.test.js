const {test}=require('node:test');const assert=require('node:assert/strict');
const {createCisWorkflow}=require('./cisWorkflow');const {VERSION}=require('./cisExtraction');
test('CIS retries use persisted text, cache success and never reread or OCR the file',async()=>{
 let saved={syllabusText:'Previously extracted syllabus text',sourceHash:'hash',extractionVersion:'pending',modules:[],outcomes:[],experiments:[]};let attempts=0;
 const db={query:async(sql,args)=>{
  if(sql.startsWith('CREATE'))return [{}];
  if(sql.startsWith('SELECT csa'))return [[{subject_code:'TEST',allocation_id:1}]];
  if(sql.startsWith('SELECT content_json'))return [[{content_json:JSON.stringify(saved),asset_json:'{"publicId":"saved-file"}'}]];
  if(sql.startsWith('UPDATE cis_sources')){saved=JSON.parse(args[0]);return [{affectedRows:1}];}
  throw Error(sql);
 }};
 const workflow=createCisWorkflow(db,null,{extractFile:async()=>{throw Error('File extraction must not run');},extractText:async text=>{
  assert.equal(text,'Previously extracted syllabus text');attempts++;
  if(attempts===1)throw Error('Temporary provider error');
  return {extractionVersion:VERSION,modules:[{number:1,details:'Topics'}],outcomes:[],experiments:[]};
 }});
 await assert.rejects(workflow.generateFromText('EC0001',1),/Temporary/);
 assert.equal(saved.syllabusText,'Previously extracted syllabus text');
 const content=await workflow.generateFromText('EC0001',1);
 assert.equal(content.extractionVersion,VERSION);assert.equal(content.syllabusText,saved.syllabusText);
 await workflow.generateFromText('EC0001',1);assert.equal(attempts,2);
});
