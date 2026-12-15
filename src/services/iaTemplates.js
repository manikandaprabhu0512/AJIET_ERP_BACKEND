const fs = require('node:fs');
const path = require('node:path');
const Zip = require('pizzip');
const {DOMParser, XMLSerializer} = require('@xmldom/xmldom');
const {applyWordUnicode, wordText} = require('./wordUnicode');
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const KINDS = ['questionPaper', 'scheme', 'scrutiny', 'assessment'];
const direct = (n, tag) => Array.from(n.childNodes).filter(c=>c.localName===tag);
const text = n => Array.from(n.getElementsByTagNameNS(W,'t')).map(t=>t.textContent).join('');
function setText(node, value) {
  const doc=node.ownerDocument;
  const oldParagraph=node.localName==='p'?node:node.getElementsByTagNameNS(W,'p')[0];
  const p=node.localName==='p'?node:doc.createElementNS(W,'w:p');
  const pp=oldParagraph && direct(oldParagraph,'pPr')[0]?.cloneNode(true);
  const rp=oldParagraph?.getElementsByTagNameNS(W,'rPr')[0]?.cloneNode(true);
  if(node.localName==='p') { while(p.firstChild)p.removeChild(p.firstChild); }
  else { for(const child of Array.from(node.childNodes))if(child.localName!=='tcPr')node.removeChild(child);node.appendChild(p); }
  if(pp)p.appendChild(pp);
  const r=doc.createElementNS(W,'w:r');if(rp)r.appendChild(rp);
  const t=doc.createElementNS(W,'w:t');t.setAttribute('xml:space','preserve');
  t.appendChild(doc.createTextNode(wordText(value)));r.appendChild(t);p.appendChild(r);
}
function buildIaTemplate(kind, subject, ia) {
  if(!KINDS.includes(kind)||!['IA1','IA2'].includes(ia))throw Object.assign(Error('Choose a valid template and IA.'),{status:400});
  const zip=new Zip(fs.readFileSync(path.join(__dirname,'../../templates/ia',kind+'.docx')));
  const doc=new DOMParser().parseFromString(zip.file('word/document.xml').asText(),'application/xml');
  const body=doc.getElementsByTagNameNS(W,'body')[0];
  const semester=Number(subject.semester);
  const ordinal=['','First','Second','Third','Fourth','Fifth','Sixth','Seventh','Eighth'][semester]||String(subject.semester||'');
  const roman=['','I','II','III','IV','V','VI','VII','VIII'][semester]||String(subject.semester||'');
  const degree=subject.degree || (/MBA|MCA/.test(subject.dept_code||'')?'P.G.':'B.E.');
  for(const p of direct(body,'p')) {
    const value=text(p).trim();
    if(value.includes('18ME751')) {
      // Replace the code in its own runs to preserve the adjacent USN boxes.
      const runs=Array.from(p.getElementsByTagNameNS(W,'t'));
      if(runs.some(t=>t.textContent.includes('18ME751')))for(const t of runs)t.textContent=t.textContent.replaceAll('18ME751',subject.subject_code);
      else setText(p,value.replaceAll('18ME751',subject.subject_code));
    } else if(/Seventh Semester/.test(value)) setText(p,`${ordinal} Semester ${degree} CIE Test-${ia.slice(-1)}, __________`);
    else if(/^Energy and Environment$/i.test(value))setText(p,subject.subject_name);
    else if(/^(Time|Duration):/.test(value))setText(p,`${value.startsWith('Duration')?'Duration':'Time'}: __________           Max. Marks: __________`);
    else if(/^ACADEMIC YEAR:/.test(value))setText(p,`ACADEMIC YEAR: ${subject.academic_year||''}`);
  }
  const tables=direct(body,'tbl');
  if(kind==='assessment') {
    const rows=direct(tables[0],'tr').map(r=>direct(r,'tc'));
    const values=[[subject.subject_name],[subject.subject_code,subject.subject_category||''],['',subject.credits??''],['',''],[roman,ia.slice(-1)]];
    rows.forEach((cells,i)=>cells.forEach((cell,j)=>{if(j%2===1)setText(cell,values[i][(j-1)/2]);}));
    for(const table of tables.slice(1,-1)) {
      direct(table,'tr').forEach((row,i)=>{
        const cells=direct(row,'tc');
        if(i===0) { for(const cell of cells)if(text(cell).includes('/100'))setText(cell,text(cell).replaceAll('/100','/____'));return; }
        cells.forEach((cell,j)=>{if(j>0 && text(cell).trim()!=='TOTAL')setText(cell,'');});
      });
    }
  } else {
    for(const [i,row] of direct(tables[0],'tr').entries()) {
      const cells=direct(row,'tc');
      if(i===0 || cells.length===1)continue;
      for(const cell of cells.slice(kind==='scheme'?1:2))setText(cell,'');
    }
  }
  // Keep source headers, logos, table geometry, instructions and signature labels.
  applyWordUnicode(doc);
  zip.file('word/document.xml',Buffer.from(new XMLSerializer().serializeToString(doc),'utf8'));
  return zip.generate({type:'nodebuffer',compression:'DEFLATE'});
}
module.exports={buildIaTemplate,KINDS};
