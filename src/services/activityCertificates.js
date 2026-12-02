const { randomUUID } = require('node:crypto');
const cloudinary = require('cloudinary').v2;
const { RegistrationImageError, matchesImageType, getProfilePhotoUrl } = require('./registrationImages');

const certificatePrefix = 'ajiet-erp/student/certificates/';

async function uploadActivityCertificate(dataUrl) {
  const match = typeof dataUrl === 'string' && dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match || match[2].length > Math.ceil(5 * 1024 * 1024 / 3) * 4) {
    throw new RegistrationImageError(400, 'Choose a JPEG, PNG, or WebP certificate up to 5 MB.');
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > 5 * 1024 * 1024 || !matchesImageType({ buffer, mimetype: match[1] })) {
    throw new RegistrationImageError(400, 'Choose a valid JPEG, PNG, or WebP certificate up to 5 MB.');
  }
  const publicId = `${certificatePrefix}${randomUUID()}`;
  if (!getProfilePhotoUrl(publicId)) {
    throw new RegistrationImageError(503, 'Certificate uploads are unavailable. Please contact the ERP administrator.');
  }
  cloudinary.config({
    cloud_name: process.env.cloudinary_cloud_name,
    api_key: process.env.cloudinary_api_key,
    api_secret: process.env.cloudinary_api_secret,
    secure: true,
  });
  try {
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream({
        public_id: publicId, resource_type: 'image', type: 'authenticated',
        allowed_formats: ['jpg', 'jpeg', 'png', 'webp'], overwrite: false,
        timeout: 30000, disable_promise: true,
      }, (error, result) => error ? reject(error) : resolve(result));
      stream.on('error', reject);
      stream.end(buffer);
    });
    return result.public_id;
  } catch {
    throw new RegistrationImageError(502, 'Unable to upload the certificate. Please try again.');
  }
}

function withCertificateUrl(activity) {
  const publicId = activity.certificate_url;
  if (!publicId?.startsWith(certificatePrefix)) return activity;
  return { ...activity, certificate_public_id: publicId, certificate_url: getProfilePhotoUrl(publicId) };
}

module.exports = { uploadActivityCertificate, withCertificateUrl };
