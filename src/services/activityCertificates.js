const local = require('./localFiles');
const { RegistrationImageError, matchesImageType, getProfilePhotoUrl } = require('./registrationImages');


async function uploadActivityCertificate(dataUrl) {
  const match = typeof dataUrl === 'string' && dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match || match[2].length > Math.ceil(5 * 1024 * 1024 / 3) * 4) {
    throw new RegistrationImageError(400, 'Choose a JPEG, PNG, or WebP certificate up to 5 MB.');
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > 5 * 1024 * 1024 || !matchesImageType({ buffer, mimetype: match[1] })) {
    throw new RegistrationImageError(400, 'Choose a valid JPEG, PNG, or WebP certificate up to 5 MB.');
  }
  return local.save(buffer, 'student/certificates', match[1]);
}

function withCertificateUrl(activity) {
  const publicId = activity.certificate_url;
  if (!publicId?.startsWith('local/')) return activity;
  return { ...activity, certificate_public_id: publicId, certificate_url: getProfilePhotoUrl(publicId) };
}

module.exports = { uploadActivityCertificate, withCertificateUrl };
