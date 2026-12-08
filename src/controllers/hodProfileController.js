const db = require('../config/db');
const { createHodProfileService, validateHodProfile } = require('../services/hodProfiles');
const { uploadHodPhoto, uploadHodSignature, deleteRegistrationImages } = require('../services/registrationImages');
const profiles = createHodProfileService(db);

exports.complete = async (req, res) => {
  const uploaded = [];
  let committed = false;
  res.set('Cache-Control', 'no-store');
  try {
    validateHodProfile(req.body);
    // Authorize before making an external upload, then lock/revalidate when saving.
    await profiles.checkSetup(req.body.profileToken);
    const photo = req.files?.profilePhoto?.[0];
    const signature = req.files?.signature?.[0];
    const photoId = photo ? await uploadHodPhoto(photo, uploaded) : null;
    const signatureId = signature ? await uploadHodSignature(signature, uploaded) : null;
    const result = await profiles.complete(req.body.profileToken, req.body, photoId, signatureId);
    committed = true;
    res.json(result);
  } catch (error) {
    console.error('HOD profile setup failed:', error.code || error.status || 'unexpected');
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to save your profile. Please try again.' });
  } finally {
    if (!committed && uploaded.length) await deleteRegistrationImages(uploaded);
  }
};
