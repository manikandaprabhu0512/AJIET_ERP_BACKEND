const EXPERIENCE_FIELDS = [
  'teachingExpLecturerAsstProf', 'teachingExpAssocProf', 'teachingExpProf',
  'industryExpYears', 'researchExpYears', 'otherExpYears',
];

const designationCategory = (designation) => ({
  'Lecturer': 'teachingExpLecturerAsstProf',
  'Assistant Professor': 'teachingExpLecturerAsstProf',
  'Associate Professor': 'teachingExpAssocProf',
  'Professor': 'teachingExpProf',
}[designation] || '');

const today = (now = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(now);

function parseDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

function prepareExperience(data, now = new Date()) {
  const asOf = data.experienceAsOfDate || today(now);
  if (!parseDate(asOf) || asOf > today(now)) throw new Error('Experience as of date must be a valid date up to today.');
  const category = designationCategory(data.designation) || data.experienceCategory;
  if (!EXPERIENCE_FIELDS.includes(category)) throw new Error('Select the current experience category.');
  const result = { experienceAsOfDate: asOf, experienceCategory: category };
  for (const field of EXPERIENCE_FIELDS) {
    const value = data[field] == null || data[field] === '' ? 0 : Number(data[field]);
    if (!Number.isFinite(value) || value < 0 || value > 50) throw new Error('Experience must be between 0 and 50 years.');
    result[field] = value;
  }
  return result;
}

function elapsedYears(start, end) {
  if (end <= start) return 0;
  // Calendar anniversaries avoid leap years adding or losing a full year.
  const anniversary = (year) => new Date(Date.UTC(year, start.getUTCMonth(), Math.min(
    start.getUTCDate(), new Date(Date.UTC(year, start.getUTCMonth() + 1, 0)).getUTCDate()
  )));
  let years = end.getUTCFullYear() - start.getUTCFullYear();
  if (anniversary(start.getUTCFullYear() + years) > end) years--;
  const previous = anniversary(start.getUTCFullYear() + years);
  const next = anniversary(start.getUTCFullYear() + years + 1);
  return years + (end - previous) / (next - previous);
}

function calculateExperience(profile, now = new Date()) {
  const total = (values) => Number(EXPERIENCE_FIELDS.reduce((sum, field) => {
    if (field === 'researchExpYears') return sum;
    const years = Number(values[field] || 0);
    return sum + (Number.isFinite(years) && years >= 0 ? years : 0);
  }, 0).toFixed(2));
  const result = { ...profile, totalProfessionalExperience: total(profile) };
  const start = parseDate(profile.experienceAsOfDate);
  const category = profile.experienceCategory || designationCategory(profile.designation);
  // Old profiles have no confirmed baseline date; keep their saved experience unchanged.
  if (!start || !EXPERIENCE_FIELDS.includes(category)) return result;
  let end = parseDate(today(now));
  // A future inactive-status flow can supply the effective end date here.
  const stopped = parseDate(profile.experienceEndDate);
  if (stopped && stopped < end) end = stopped;
  const baseline = Number(profile[category] || 0);
  if (!Number.isFinite(baseline)) return result;
  result[category] = Number((baseline + elapsedYears(start, end)).toFixed(2));
  result.totalProfessionalExperience = total(result);
  result.experienceCalculatedThrough = end.toISOString().slice(0, 10);
  return result;
}

module.exports = { prepareExperience, calculateExperience, elapsedYears };
