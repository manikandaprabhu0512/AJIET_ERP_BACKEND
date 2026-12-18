const multer = require("multer");
const svc = require("../services/cisWorkflow").getCisWorkflow();
const parse = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1 },
}).single("document");
exports.upload = (req, res, next) =>
  parse(req, res, (error) =>
    error || !req.file
      ? res.status(400).json({ message: "Upload one document up to 5 MB." })
      : next(),
  );
exports.faculty = (req, res, next) =>
  req.user?.role === "faculty"
    ? next()
    : res.status(403).json({ message: "Faculty access required." });
exports.hod = (req, res, next) =>
  req.user?.role === "hod"
    ? next()
    : res.status(403).json({ message: "HOD access required." });
for (const action of [
  "state",
  "source",
  "template",
  "submit",
  "list",
  "review",
  "download",
  "notifications",
  "read",
])
  exports[action] = async (req, res) => {
    res.set("Cache-Control", "no-store");
    const owner = String(req.user.username || "").toUpperCase();
    try {
      if (action === "state")
        return res.json(await svc.state(owner, Number(req.params.id)));
      if (action === "source") {
        if (!/\.(pdf|txt)$/i.test(req.file.originalname))
          return res
            .status(400)
            .json({ message: "Upload a selectable PDF or TXT syllabus." });
        return res.json(
          await svc.saveSource(owner, Number(req.params.id), req.file),
        );
      }
      if (action === "template") {
        const data = await svc.template(owner, Number(req.params.id));
        res.set(
          "Content-Type",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        );
        res.set(
          "Content-Disposition",
          'attachment; filename="' + data.fileName + '"',
        );
        return res.send(data.buffer);
      }
      if (action === "submit") {
        if (!/\.docx$/i.test(req.file.originalname))
          return res
            .status(400)
            .json({ message: "Upload the completed DOCX document." });
        return res.json(
          await svc.submit(owner, Number(req.params.id), req.file),
        );
      }
      if (action === "list")
        return res.json({ submissions: await svc.list(owner) });
      if (action === "review")
        return res.json(
          await svc.review(owner, Number(req.params.id), req.body),
        );
      if (action === "download")
        return res.json({
          url: await svc.download(
            { ...req.user, username: owner },
            Number(req.params.id),
          ),
        });
      if (action === "notifications")
        return res.json(await svc.notifications(owner));
      if (action === "read") {
        await svc.read(owner, Number(req.params.id));
        return res.json({ success: true });
      }
    } catch (error) {
      if (error.retryAfter) res.set("Retry-After", String(error.retryAfter));
      if (!error.status)
        console.error("CIS operation failed:", error.code || error.name);
      return res.status(error.status || 500).json({
        code: error.connectionCode,
        message: error.status
          ? error.message
          : "Unable to complete the CIS request. Please try again.",
      });
    }
  };
