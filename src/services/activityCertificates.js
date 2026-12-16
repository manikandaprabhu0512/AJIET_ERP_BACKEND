const local = require('./localFiles');
const { RegistrationImageError, matchesImageType, getProfilePhotoUrl } = require('./registrationImages');

function matchesPdfFile(buffer) {
  return Buffer.isBuffer(buffer) && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}

async function uploadActivityCertificate(dataUrl) {
  const match = typeof dataUrl === 'string' && dataUrl.match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match || match[2].length > Math.ceil(5 * 1024 * 1024 / 3) * 4) {
    throw new RegistrationImageError(400, 'Choose a JPEG, PNG, WebP, or PDF certificate up to 5 MB.');
  }
  const mime = match[1];
  const buffer = Buffer.from(match[2], 'base64');
  const isValidFile = mime === 'application/pdf'
    ? matchesPdfFile(buffer)
    : matchesImageType({ buffer, mimetype: mime });
  if (!buffer.length || buffer.length > 5 * 1024 * 1024 || !isValidFile) {
    throw new RegistrationImageError(400, 'Choose a valid JPEG, PNG, WebP, or PDF certificate up to 5 MB.');
  }
  return local.save(buffer, 'student/certificates', mime);
}

function withCertificateUrl(activity) {
  const publicId = activity.certificate_url;
  const isPdf = typeof publicId === 'string' && (/\.pdf$/i.test(publicId) || /^data:application\/pdf;/i.test(publicId));
  if (!publicId?.startsWith('local/')) return { ...activity, certificate_is_pdf: isPdf };
  return {
    ...activity,
    certificate_public_id: publicId,
    certificate_is_pdf: isPdf,
    certificate_url: getProfilePhotoUrl(publicId),
  };
}

module.exports = { uploadActivityCertificate, withCertificateUrl };
