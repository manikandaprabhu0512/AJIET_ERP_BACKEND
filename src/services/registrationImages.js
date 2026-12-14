const local = require('./localFiles');


class RegistrationImageError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function matchesImageType({ buffer, mimetype }) {
  switch (mimetype) {
    case 'image/jpeg':
      return buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    case 'image/png':
      return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case 'image/webp':
      return buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
    default:
      return false;
  }
}

async function uploadRegistrationImages(files, role, uploadedIds, { photoOnly = false, signatureOnly = false } = {}) {
  const images = signatureOnly ? [['signature', files?.signature?.[0]]] : photoOnly ? [['photo', files?.profilePhoto?.[0]]] : [
    ['photo', files?.profilePhoto?.[0]],
    ['signature', files?.signature?.[0]],
  ];
  if (images.some(([, file]) => !file)) {
    throw new RegistrationImageError(400, 'A profile photo and signature are required.');
  }

  for (const [kind, file] of images) {
    if (file && !matchesImageType(file)) {
      throw new RegistrationImageError(400, `The ${kind} must be a valid JPEG, PNG, or WebP image.`);
    }
  }

  const publicIds = [];
  for (const [kind, file] of images) {
    if (!file) {
      publicIds.push(null);
      continue;
    }

    try {
      const key = await local.save(file.buffer, `${role}/${kind}`, file.mimetype);
      uploadedIds.push(key);
      publicIds.push(key);
    } catch (error) {
      if (Number(error.http_code) === 400) {
        throw new RegistrationImageError(400, `The ${kind} could not be processed. Choose another image.`);
      }
      console.error('Registration image upload failed:', error.http_code || error.code || 'unknown error');
      throw new RegistrationImageError(502, `Unable to upload the ${kind}. Please try again.`);
    }
  }
  return publicIds;
}

async function deleteRegistrationImages(publicIds) {
  await Promise.all(publicIds.filter(Boolean).map(local.remove));
}
function getProfilePhotoUrl(publicId) { return local.url(publicId); }

async function uploadHodPhoto(file, uploadedIds) {
  const [publicId] = await uploadRegistrationImages({ profilePhoto: [file] }, 'hod', uploadedIds, { photoOnly: true });
  return publicId;
}

async function uploadHodSignature(file, uploadedIds) {
  const [publicId] = await uploadRegistrationImages({ signature: [file] }, 'hod', uploadedIds, { signatureOnly: true });
  return publicId;
}

module.exports = { RegistrationImageError, uploadRegistrationImages, uploadHodPhoto, uploadHodSignature, deleteRegistrationImages, getProfilePhotoUrl, matchesImageType };
