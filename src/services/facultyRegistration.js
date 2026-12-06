const DESIGNATIONS = ['Professor', 'Associate Professor', 'Assistant Professor', 'Adjunct Professor', 'Visiting Faculty', 'Lecturer'];
const PHD_STREAMS = ['Engineering & Technology', 'Sciences', 'Management', 'Computer Applications', 'Other'];
const PG_STREAMS = ['Engineering & Technology', 'Computer Applications', 'Management', 'Science', 'Other'];
const REMOVED_FIELDS = [
  'vtuFacultyId', 'awards', 'licInstitutionName', 'memberOfVtuExecutiveCouncil',
  'memberOfVtuAcademicSenate', 'memberOfVtuBoardOfStudies', 'memberOfVtuBoardOfExamination',
];

function visibleFacultyProfile(data) {
  const result = { ...data };
  // Keep the identifier from older registrations under the single supported field.
  if (!result.vtuId && result.vtuFacultyId) result.vtuId = result.vtuFacultyId;
  for (const key of REMOVED_FIELDS) delete result[key];
  return result;
}

function prepareFacultyRegistration(data) {
  const result = { ...data };
  for (const field of ['vtuId', 'vidwanId', 'aicteId', 'phdCourse', 'phdStream', 'pgCourse', 'pgStream', 'ugCourse', 'designation']) {
    if (data[field] != null && typeof data[field] !== 'string') throw new Error(`${field} must be text.`);
    result[field] = (data[field] || '').trim();
  }
  result.vtuId = result.vtuId.toUpperCase();
  if (!DESIGNATIONS.includes(result.designation)) throw new Error('Select a valid faculty designation.');
  if (result.phdStream && !PHD_STREAMS.includes(result.phdStream)) throw new Error('Select a valid Ph.D. stream.');
  if (!PG_STREAMS.includes(result.pgStream)) throw new Error('Select a valid PG stream.');
  if (!result.pgCourse) throw new Error('PG Course is required.');
  if (!result.ugCourse) throw new Error('UG Course / Branch / Combination is required.');
  if (data.declarationAccepted !== true) throw new Error('You must accept the institutional declaration.');
  for (const key of [...REMOVED_FIELDS, 'password', 'totalProfessionalExperience', 'experienceEndDate', 'experienceCalculatedThrough']) delete result[key];
  return result;
}

module.exports = { prepareFacultyRegistration, visibleFacultyProfile };
