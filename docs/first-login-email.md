# Student, faculty and HOD first-login email verification

First login verifies the initial password, emails a six-digit OTP to the email stored on the account, verifies that OTP on the backend, and requires a new password. Only then does the backend return a dashboard JWT. Returning users continue to log in normally. Forgot Password email integration is deferred. HOD accounts also complete a profile before returning to login.

## Gmail configuration

The backend `.env` and `.env.example` contain these settings:

```dotenv
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=replace-with-sender@gmail.com
SMTP_PASS=replace-with-gmail-app-password
SMTP_FROM=AJIET ERP <replace-with-sender@gmail.com>
MAIL_FROM_NAME="AJIET ERP System"
```

Replace the sender address in `SMTP_USER` and `SMTP_FROM`. `MAIL_FROM_NAME` controls the displayed sender name; it defaults to AJIET ERP System. Enable Google 2-Step Verification and generate an App Password for `SMTP_PASS`; do not use the normal Gmail account password. Workspace administrators may restrict App Passwords. Keep `.env` out of Git and credentials out of frontend environment files.

Google setup: https://support.google.com/accounts/answer/185833

Install backend dependencies, create the OTP table on each deployed database, and restart the backend:

```sh
npm install
node migrations/migrate_first_login_otp.js
npm run dev
```

The migration is idempotent. It has already been applied to the database configured in this workspace. Frontend and backend must be deployed together.

## Verification rules

- OTPs expire after five minutes, allow five incorrect attempts, and can be resent after 60 seconds (at most ten emails per account per hour).
- Resending invalidates the old code and verification session. Restarting login also respects the account cooldown.
- OTP and password tokens are opaque random values. The database stores hashes, expiry and attempts; the OTP is never returned to the browser or logged.
- A successfully verified OTP grants five minutes to change the password. Grants can be used once. Faculty password changes synchronize both `users` and `faculty` records.
- New passwords require at least eight characters, at most 72 UTF-8 bytes, and must differ from the initial password and ID.
- Protected endpoints reject accounts still marked `is_first_login`, including old registration/login tokens. The legacy password endpoint rejects student/faculty/HOD changes without verification.
- Real student/faculty/HOD login failures never fall back to mock authentication. Forgot Password displays an unavailable message for these roles until its real verification flow is implemented.
- Login/verification routes also have an IP limit of 60 requests per 15 minutes. Configure Express `trust proxy` appropriately for the actual reverse proxy before deploying behind one; do not enable unrestricted trust.
- SMTP failures return a delivery error and do not advance login. SMTP secrets and OTPs are not included in API errors.

## Checks

```sh
node --test src/services/firstLoginOtp.test.js src/controllers/firstLoginAuth.test.js
```

Automated tests use mocked delivery. After configuring Gmail, manually verify first login with a test student and test faculty account using their registered email, then log in again with the new password. Actual Gmail delivery cannot be checked until the placeholders are replaced.


## HOD provisioning and profile completion

On each deployed database, run `node seed_departments.js` before `node migrations/migrate_hod_onboarding.js` (after the OTP migration). The department seed includes EC and BH and preserves existing department rows. The HOD migration creates the eleven logins with supplied email addresses below; initial passwords equal their usernames and are stored as bcrypt hashes. It preserves existing passwords and profiles on subsequent runs, and stops on conflicting login details. Run these commands with the server's production `DB_NAME`; pushing code through Git does not copy database rows. Do not run `seed_academic.js` for this purpose: that script also creates sample faculty and other academic data.

| Login | Registered email | Department code |
| --- | --- | --- |
| HODME | hodmech@ajiet.edu.in | ME |
| HODCS | hodcseajiet@ajiet.edu.in | CSE |
| HODMC | hodmca@ajiet.edu.in | MCA |
| HODMB | hodmba@ajiet.edu.in | MBA |
| HODEC | hodece@ajiet.edu.in | EC |
| HODAI | hodaiml@ajiet.edu.in | CSEAIML |
| HODAD | hodaids@ajiet.edu.in | AIDS |
| HODIC | hodicb@ajiet.edu.in | CSEIOT |
| HODCV | hodcivil@ajiet.edu.in | CE |
| HODIS | hodise@ajiet.edu.in | ISE |
| HODXY | ajieterp@ajiet.edu.in | TEST |

No accounts are created for departments without supplied email addresses. The TEST department isolates HODXY from actual department records. If HODXY already exists in another database with a different email address, the migration stops without changing its password or profile; resolve that email deliberately before rerunning.

HOD flow: initial credentials -> email OTP -> new password -> profile popup -> return to login -> sign in with the new password. Profile completion requires title, full name and mobile number. HOD appointment date, photo and signature are optional. Full names are stored in uppercase. Mobile numbers use the same country selector as signup; India requires exactly 10 digits, and international numbers require 6 or more national digits with a maximum of 15 digits including the country code. Optional photo and signature uploads use the existing private local upload storage with JPEG/PNG/WebP validation and a 2 MB limit.

Profile setup uses a separate opaque grant, stored hashed, expiring after 30 minutes. It cannot authorize dashboard requests. The profile endpoint takes only permitted personal fields; official email, department, designation and account status cannot be changed through it. Saving consumes the grant. No dashboard JWT is issued until a subsequent login with a completed, active profile. Closing or refreshing before profile completion is safe: login with the new password reopens setup. Existing HOD accounts can complete missing profile details without resetting their current password.

Administrators can deactivate an HOD via `hod_profiles.is_active`; there is no self-service status control. Protected routes check this flag and profile completion, including for previously issued HOD tokens.

For an existing HOD database, run `node migrations/migrate_hod_signature_country.js` before restarting the backend after the country-code/signature update. This migration adds columns without resetting accounts or profiles. Signature files are stored as private local images, with only their local file references in the database.

The first-login email uses the configured MAIL_LOGO_URL. The logo is hosted by the backend under /uploads/branding/email-logo.png; use a publicly reachable HTTPS origin in production. Run node scripts/configure_email_logo.js to prepare it. See local-uploads.md for storage configuration and migration instructions.
