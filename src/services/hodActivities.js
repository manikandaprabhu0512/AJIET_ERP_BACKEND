const facultyActivityTypes = {
  publications: { label: 'Publications', table: 'faculty_publications', title: 'title_of_paper', organization: 'journal_conference_name', date: 'publication_date' },
  patents: { label: 'Patents', table: 'faculty_patents', title: 'title', organization: 'applicant_name', date: 'filed_date' },
  funding: { label: 'Funding', table: 'faculty_funding', title: 'project_title', organization: 'agency', date: 'submission_date' },
  research: { label: 'Research', table: 'faculty_research', title: 'research_area', organization: 'scholar_name', date: 'research_date' },
  awards: { label: 'Awards', table: 'faculty_awards', title: 'award_title', organization: 'conferring_body', date: 'award_date' },
  workshops: { label: 'Workshops', table: 'faculty_workshops', title: 'workshop_title', organization: 'organizing_institute', date: 'from_date' },
  fdp: { label: 'FDPs', table: 'faculty_fdp', title: 'fdp_title', organization: 'organizing_institute', date: 'from_date' },
};

const displayValue = (value) => value instanceof Date ? value.toISOString().slice(0, 10) : value == null ? '' : String(value);
const displayPublicationDate = (value) => value instanceof Date
  ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
  : displayValue(value);
const labels = { issn_isbn: 'ISSN / ISBN', doi_link: 'DOI Link', co_pi: 'Co-PI', pi: 'Principal Investigator', usn: 'USN', is_starred_citation: 'Starred Citation', certificate_name: 'Certificate File Name', document_name: 'Document File Name' };
const labelFor = (key) => labels[key] || key.split('_').map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');

function facultyActivity(row, category) {
  const type = facultyActivityTypes[category];
  const details = Object.entries(row).filter(([key, value]) => !['id', 'faculty_id', 'faculty_name'].includes(key) && value != null && value !== '')
    .map(([key, value]) => ({ label: labelFor(key), value: key === 'is_starred_citation' ? (value ? 'Yes' : 'No') : key === 'publication_date' ? displayPublicationDate(value) : displayValue(value) }));
  const doi = typeof row.doi_link === 'string' && /^https?:\/\//i.test(row.doi_link) ? row.doi_link : null;
  return { id: row.id, ownerId: row.faculty_id, ownerName: row.faculty_name, category: type.label,
    title: row[type.title] || '', organization: row[type.organization] || '',
    date: category === 'publications'
      ? displayPublicationDate(row.publication_date)
      : displayValue(row[type.date] || row.year || row.created_at),
    academicYear: row.academic_year, details, link: doi };
}

function studentActivity(row) {
  return { id: row.id, ownerId: row.usn, ownerName: row.student_name,
    category: row.category === 'Others' ? row.other_category_title || 'Others' : row.category,
    title: row.title, organization: row.organizer || '', date: displayValue(row.event_date),
    semester: row.semester, academicYear: row.academic_year, section: row.section, hasCertificate: Boolean(row.has_certificate),
    details: [ ['Semester', row.semester], ['Academic Year', row.academic_year], ['Section', row.section], ['Submitted', displayValue(row.created_at)] ]
      .map(([label, value]) => ({ label, value: displayValue(value) })) };
}

module.exports = { facultyActivityTypes, facultyActivity, studentActivity };
