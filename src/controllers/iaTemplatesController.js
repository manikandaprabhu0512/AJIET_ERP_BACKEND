const db=require('../config/db');
const {buildIaTemplate,KINDS}=require('../services/iaTemplates');
exports.download=async(req,res)=>{
  if(req.user?.role!=='faculty')return res.status(403).json({message:'Faculty access required.'});
  const {allocationId,ia}=req.query;
  if(!/^\d+$/.test(String(allocationId)) || !Number.isSafeInteger(Number(allocationId)) || Number(allocationId)<1 || !['IA1','IA2'].includes(ia) || !KINDS.includes(req.params.kind))return res.status(400).json({message:'Select a valid allotted subject, IA and document format.'});
  try {
    const [[subject]]=await db.query(`SELECT cs.subject_code, cs.subject_name, cs.semester, cs.subject_category, cs.credits, csa.academic_year, csa.dept_code
      FROM curriculum_subject_allotments csa JOIN curriculum_subjects cs ON cs.id=csa.curriculum_subject_id AND cs.dept_code=csa.dept_code
      WHERE csa.id=? AND UPPER(csa.faculty_id)=?`,[allocationId,String(req.user.username).toUpperCase()]);
    if(!subject)return res.status(403).json({message:'This subject is not allotted to you.'});
    const buffer=buildIaTemplate(req.params.kind,subject,ia);
    const code=subject.subject_code.replace(/[^A-Za-z0-9_-]/g,'_');
    res.set({'Content-Type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','Content-Disposition':`attachment; filename="${code}_${ia}_${req.params.kind}.docx"`,'Cache-Control':'private, no-store'});
    return res.send(buffer);
  } catch(error) { console.error('IA template generation failed:',error.code||error.message);return res.status(500).json({message:'Unable to prepare the IA template. Please try again.'}); }
};
