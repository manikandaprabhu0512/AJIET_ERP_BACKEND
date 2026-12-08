const { randomUUID } = require('node:crypto');
const cloudinary = require('cloudinary').v2;

const deliveryType = 'authenticated';
const allowedFormats = ['jpg', 'jpeg', 'png', 'webp'];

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

  const {
    cloudinary_cloud_name: cloudName,
    cloudinary_api_key: apiKey,
    cloudinary_api_secret: apiSecret,
  } = process.env;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new RegistrationImageError(503, 'Image uploads are unavailable. Please contact the ERP administrator.');
  }
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });

  const publicIds = [];
  for (const [kind, file] of images) {
    if (!file) {
      publicIds.push(null);
      continue;
    }

    try {
      const result = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({
          public_id: `ajiet-erp/${role}/${kind}/${randomUUID()}`,
          resource_type: 'image',
          type: deliveryType,
          allowed_formats: allowedFormats,
          overwrite: false,
          timeout: 30000,
          disable_promise: true,
        }, (error, result) => error ? reject(error) : resolve(result));
        stream.on('error', reject);
        stream.end(file.buffer);
      });
      uploadedIds.push(result.public_id);
      publicIds.push(result.public_id);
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
  const results = await Promise.allSettled(publicIds.map(async (id) =>
    cloudinary.uploader.destroy(id, { resource_type: 'image', type: deliveryType, timeout: 10000 }),
  ));
  if (results.some((result) =>
    result.status === 'rejected' || !['ok', 'not found'].includes(result.value?.result),
  )) {
    console.error('One or more registration images could not be cleaned up.');
  }
}

function getProfilePhotoUrl(publicId) {
  if (!publicId) return null;
  const { cloudinary_cloud_name, cloudinary_api_key, cloudinary_api_secret } = process.env;
  if (!cloudinary_cloud_name || !cloudinary_api_key || !cloudinary_api_secret) return null;
  return cloudinary.url(publicId, {
    cloud_name: cloudinary_cloud_name,
    api_key: cloudinary_api_key,
    api_secret: cloudinary_api_secret,
    secure: true,
    resource_type: 'image',
    type: deliveryType,
    sign_url: true,
  });
}

async function uploadHodPhoto(file, uploadedIds) {
  const [publicId] = await uploadRegistrationImages({ profilePhoto: [file] }, 'hod', uploadedIds, { photoOnly: true });
  return publicId;
}

async function uploadHodSignature(file, uploadedIds) {
  const [publicId] = await uploadRegistrationImages({ signature: [file] }, 'hod', uploadedIds, { signatureOnly: true });
  return publicId;
}

module.exports = { RegistrationImageError, uploadRegistrationImages, uploadHodPhoto, uploadHodSignature, deleteRegistrationImages, getProfilePhotoUrl, matchesImageType };
