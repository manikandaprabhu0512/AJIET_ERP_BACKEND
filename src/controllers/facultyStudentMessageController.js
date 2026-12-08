const db = require('../config/db');
const { createFacultyStudentMessages } = require('../services/facultyStudentMessages');
const messages = createFacultyStudentMessages(db);
const fail = (message, status) => Object.assign(new Error(message), { status });
function faculty(req) {
  if (req.user?.role !== 'faculty') throw fail('Only faculty can send student messages.', 403);
  const id = String(req.user.username || '').trim().toUpperCase();
  if (!id || (req.params.faculty_id && req.params.faculty_id.toUpperCase() !== id)) throw fail('You can only access your own sent messages.', 403);
  return id;
}
function student(req) {
  if (req.user?.role !== 'student' || !Number.isSafeInteger(Number(req.user.id)) || Number(req.user.id) <= 0) throw fail('Student access is required.', 403);
  if (req.params.usn && req.params.usn.toUpperCase() !== String(req.user.username).toUpperCase()) throw fail('You can only access your own notifications.', 403);
  return Number(req.user.id);
}
function positiveId(value) { if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) throw fail('A valid record ID is required.', 400); return Number(value); }
function endpoint(operation) {
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try { await operation(req, res); }
    catch (error) {
      console.error('Messaging request failed:', error.code || error.status || 'unexpected');
      res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to complete the messaging request. Please try again.' });
    }
  };
}
exports.classes = endpoint(async (req, res) => res.json({ classes: await messages.classes(faculty(req)) }));
exports.roster = endpoint(async (req, res) => res.json({ students: (await messages.students(faculty(req), positiveId(req.params.allocation_id))).map(({ usn, name }) => ({ usn, name })) }));
exports.send = endpoint(async (req, res) => {
  const result = await messages.send(faculty(req), req.body);
  res.status(result.duplicate ? 200 : 201).json({ ...result, message: `Message delivered to ${result.recipientCount} student${result.recipientCount === 1 ? '' : 's'}.` });
});
exports.sent = endpoint(async (req, res) => res.json({ messages: await messages.sent(faculty(req)) }));
exports.inbox = endpoint(async (req, res) => res.json({ messages: await messages.inbox(student(req)) }));
exports.read = endpoint(async (req, res) => { await messages.read(student(req), positiveId(req.params.message_id)); res.json({ message: 'Notification marked as read.' }); });
