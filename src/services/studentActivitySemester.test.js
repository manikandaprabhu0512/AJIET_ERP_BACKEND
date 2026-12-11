const {test}=require('node:test');const assert=require('node:assert/strict');
const {currentActivitySemester}=require('./studentActivitySemester');
test('activity limit uses the current profile semester, never future course enrollments',async()=>{
 for(const [value,expected] of [['Semester 3',3],[3,3],['Semester 4',4],['Semester 8',8],[null,1],['Semester 9',1]]){
  const db={query:async(sql,args)=>{assert.match(sql,/FROM student_profiles/);assert.doesNotMatch(sql,/enrollments|MAX\(/);assert.deepEqual(args,['4JK25EC010']);return [[{current_semester:value}]];}};
  assert.equal(await currentActivitySemester(db,'4JK25EC010'),expected);
 }
});
