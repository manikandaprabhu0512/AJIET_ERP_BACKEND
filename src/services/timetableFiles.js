const { randomUUID } = require('node:crypto');
const cloudinary = require('cloudinary').v2;
const { matchesImageType, RegistrationImageError } = require('./registrationImages');

function configure() {
  const { cloudinary_cloud_name, cloudinary_api_key, cloudinary_api_secret } = process.env;
  if (!cloudinary_cloud_name || !cloudinary_api_key || !cloudinary_api_secret) {
    throw new RegistrationImageError(503, 'Timetable storage is unavailable. Please contact the ERP administrator.');
  }
  cloudinary.config({ cloud_name: cloudinary_cloud_name, api_key: cloudinary_api_key, api_secret: cloudinary_api_secret, secure: true });
}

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
  configure();
  const publicId = `ajiet-erp/faculty/timetables/${userId}/${randomUUID()}${resourceType === 'raw' ? '.pdf' : ''}`;
  try {
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream({
        public_id: publicId, resource_type: resourceType, type: 'authenticated',
        overwrite: false, timeout: 30000, disable_promise: true,
      }, (error, result) => error ? reject(error) : resolve(result));
      stream.on('error', reject);
      stream.end(file.buffer);
    });
    return { publicId: result.public_id, resourceType };
  } catch {
    throw new RegistrationImageError(502, 'Unable to upload the timetable. Please try again.');
  }
}

function timetableUrl(asset) {
  configure();
  if (asset.resourceType === 'raw') {
    return cloudinary.utils.private_download_url(asset.publicId, '', {
      resource_type: 'raw', type: 'authenticated', expires_at: Math.floor(Date.now() / 1000) + 3600, attachment: false,
    });
  }
  return cloudinary.url(asset.publicId, { resource_type: 'image', type: 'authenticated', secure: true, sign_url: true });
}

async function deleteTimetable(asset) {
  configure();
  const result = await cloudinary.uploader.destroy(asset.publicId, {
    resource_type: asset.resourceType, type: 'authenticated', timeout: 10000,
  });
  if (!['ok', 'not found'].includes(result.result)) throw new Error('Timetable cleanup failed.');
}

module.exports = { validateTimetable, uploadTimetable, timetableUrl, deleteTimetable };
