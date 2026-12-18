const {test}=require('node:test');const assert=require('node:assert/strict');
const {extractPdfPages,readScannedPage}=require('./syllabusOcr');
test('selectable text bypasses vision; scanned pages are transcribed in document order',async()=>{
 let calls=0,renders=[];const text='Module 1\n'+ 'Readable syllabus topic. '.repeat(10);
 const parser={getText:async()=>({pages:[{num:1,text},{num:2,text:'-- 2 of 3 --'},{num:3,text:'Module 3\n'+'More readable syllabus content. '.repeat(10)}]}),getScreenshot:async options=>{renders.push(options.partial[0]);return {pages:[{dataUrl:'data:image/png;base64,example'}]};}};
 const result=await extractPdfPages(parser,{env:{OPENAI_API_KEY:'test-key',OPENAI_OCR_MODEL:'gpt-4.1-mini'},fetchImpl:async(url,opts)=>{calls++;const body=JSON.parse(opts.body);assert.equal(body.model,'gpt-4.1-mini');assert.equal(body.messages[1].content[1].image_url.detail,'high');return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:'Module 2\nScanned topics'}}]})};}});
 assert.equal(calls,1);assert.deepEqual(renders,[2]);assert.ok(result.indexOf('Module 1')<result.indexOf('Module 2'));assert.ok(result.indexOf('Module 2')<result.indexOf('Module 3'));
});
test('OCR rejects truncated output and reports gateway failures',async()=>{
 await assert.rejects(readScannedPage('image',{env:{OPENAI_API_KEY:'test'},fetchImpl:async()=>({ok:true,json:async()=>({choices:[{finish_reason:'length',message:{content:'Module'}}]})})}),/did not finish/);
 await assert.rejects(readScannedPage('image',{env:{OPENAI_API_KEY:'test'},fetchImpl:async()=>{throw Error('network');}}),/Unable to reach/);
});
