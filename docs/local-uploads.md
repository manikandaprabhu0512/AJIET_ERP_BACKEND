# Local upload storage

The backend no longer uses Cloudinary for normal operation. New uploads are stored under `UPLOAD_DIR` (default: backend `uploads/`). Profiles/signatures, student certificates, timetables, CIS source/submission files and faculty achievement documents use unique relative file references. Existing database column names such as `public_id` remain for compatibility; their values now start with `local/`.

Private files are never exposed through a public static uploads directory. Existing authorized APIs issue signed, one-hour file links or return document bytes after checking ownership. Keep `JWT_SECRET` configured, set `PUBLIC_API_URL` to the externally reachable backend origin, and use HTTPS in production. The only public folder is `uploads/branding`, for the email logo. File type/size validation remains in the existing upload flows.

## Existing installations: migrate before restarting

1. Stop the backend to avoid concurrent uploads, and back up MySQL.
2. Keep the existing Cloudinary environment credentials temporarily for the one-time migration. Production no longer needs the SDK. If it is absent, install it temporarily using `npm install --no-save --package-lock=false cloudinary`.
3. From the backend directory, run `node scripts/migrate_local_uploads.js` to inspect legacy reference counts without making changes.
4. Run `node scripts/migrate_local_uploads.js --apply`. This downloads Cloudinary originals, verifies copies, extracts database data-URL attachments, and changes references only after files are written. Timetable PDFs retain their raw resource type. The script stops on errors, can be rerun, and never deletes remote originals. Legacy external non-Cloudinary URLs are preserved for manual review.
5. Rollback information is written before each database update under `UPLOAD_DIR/.migration/`. Protect this folder: it contains original references and potentially original document data. Keep the database backup and upload folder together. Do not delete the old remote assets until the installation has been verified.
6. Once migration succeeds, remove the old `cloudinary_*` settings and temporary SDK (`npm prune`), then restart the backend. Do not restart the new code with unmigrated Cloudinary references.

## Configuration

- `UPLOAD_DIR=./uploads`: use a persistent writable disk/volume on the backend server. Relative paths are resolved from the backend working directory.
- `PUBLIC_API_URL=http://localhost:5000`: set to the public backend origin in deployment.
- `JWT_SECRET`: signs private file URLs in addition to authentication tokens.
- `MAIL_LOGO_URL`: use `https://your-api-domain/uploads/branding/email-logo.png`. A localhost URL is usable for browser development but cannot be loaded by external email clients.

Run `node scripts/configure_email_logo.js` to copy the bundled PNG logo to the branding folder. An optional first argument selects another PNG. The frontend SVG can remain the source artwork; email uses PNG for compatibility. No email is sent by this script.

Back up the persistent upload volume alongside MySQL. Do not commit uploads, migration backups or secrets to Git. Multiple backend instances must share the same persistent upload volume. Deployments with disposable disks must mount persistent storage before accepting uploads.
