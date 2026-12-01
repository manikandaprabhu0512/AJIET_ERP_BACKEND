const { randomUUID } = require('node:crypto');
const cloudinary = require('cloudinary').v2;

const imageFormats = ['jpg', 'jpeg', 'png', 'webp'];
const deliveryType = 'authenticated';

class RegistrationImageError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function matchesImageType({ buffer, mimetype }) {
  if (mimetype === 'image/jpeg') return buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  if (mimetype === 'image/png') {
    return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  return mimetype === 'image/webp' && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP';
}

async function uploadRegistrationImages(files, role, uploadedIds) {
  const photo = files?.profilePhoto?.[0];
  const signature = files?.signature?.[0];
  if (!photo && !signature) return [null, null];

  for (const [file, label] of [[photo, 'Profile photo'], [signature, 'Signature']]) {
    if (file && !matchesImageType(file)) {
      throw new RegistrationImageError(`${label} must be a valid JPEG, PNG, or WebP image.`, 400);
    }
  }
  const {
    cloudinary_cloud_name: cloudName,
    cloudinary_api_key: apiKey,
    cloudinary_api_secret: apiSecret,
  } = process.env;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new RegistrationImageError('Image uploads are unavailable. Please contact the ERP administrator.', 503);
  }
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });

  const publicIds = [];
  for (const [file, kind] of [[photo, 'photo'], [signature, 'signature']]) {
    if (!file) {
      publicIds.push(null);
      continue;
    }
    const publicId = `ajiet-erp/${role}/${kind}/${randomUUID()}`;
    try {
      const result = await new Promise((resolve, reject) => {
        const upload = cloudinary.uploader.upload_stream({
          public_id: publicId,
          resource_type: 'image',
          type: deliveryType,
          allowed_formats: imageFormats,
          overwrite: false,
          timeout: 30000,
          disable_promise: true,
        }, (error, result) => error ? reject(error) : resolve(result));
        upload.on('error', reject);
        upload.end(file.buffer);
      });
      uploadedIds.push(result.public_id);
      publicIds.push(result.public_id);
    } catch (error) {
      const invalidImage = Number(error.http_code) === 400;
      throw new RegistrationImageError(
        invalidImage ? `Cloudinary could not process the ${kind} image. Choose another file.`
          : `Unable to upload the ${kind} right now. Please try again.`,
        invalidImage ? 400 : 502,
      );
    }
  }
  return publicIds;
}

async function deleteRegistrationImages(publicIds) {
  const outcomes = await Promise.allSettled(publicIds.map((publicId) =>
    cloudinary.uploader.destroy(publicId, { resource_type: 'image', type: deliveryType }),
  ));
  if (outcomes.some((outcome) =>
    outcome.status === 'rejected' || !['ok', 'not found'].includes(outcome.value.result),
  )) {
    console.error('Cloudinary registration image cleanup failed.');
  }
}

module.exports = { RegistrationImageError, uploadRegistrationImages, deleteRegistrationImages };
