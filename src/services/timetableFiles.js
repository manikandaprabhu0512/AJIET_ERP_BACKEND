const local = require('./localFiles');
const { matchesImageType, RegistrationImageError } = require('./registrationImages');

function validateTimetable(file) {
  if (!file || !Buffer.isBuffer(file.buffer) || !file.buffer.length || file.buffer.length > 5 * 1024 * 1024) {
    throw new RegistrationImageError(400, 'Choose a timetable up to 5 MB.');
  }
  const pdf = file.mimetype === 'application/pdf' && file.buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const image = ['image/png', 'image/jpeg'].includes(file.mimetype) && matchesImageType(file);
  if (!pdf && !image) throw new RegistrationImageError(400, 'Timetable must be a valid PDF, PNG, or JPEG file.');
  return pdf ? 'raw' : 'image';
}

async function uploadTimetable(file, userId) {
  const resourceType = validateTimetable(file);
  const publicId = await local.save(file.buffer, `faculty/timetables/${userId}`, file.mimetype);
  return { publicId, resourceType };
}
function timetableUrl(asset) { return local.url(asset.publicId); }
async function deleteTimetable(asset) { await local.remove(asset.publicId); }
module.exports = { validateTimetable, uploadTimetable, timetableUrl, deleteTimetable };
