# Attendance registers

Faculty access the registers through Subject Details → Attendance & Delivery Report.
Daily Entry is retained; Theory Register and Lab Register appear for the applicable
subject types. Registers use the selected subject, academic year, semester and section.

`GET /api/academic/faculty-attendance-register` requires the authenticated faculty's
subject allotment. It accepts `session_type`, optional inclusive `from_date` /
`to_date` (YYYY-MM-DD), and an optional lab `batch_id`. The existing report endpoint
is unchanged. Export files use the displayed, applied filters.

On first register load or attendance save, schema initialization creates
`faculty_attendance_sessions` and adds the nullable, indexed
`faculty_attendance_records.attendance_session_id` column. The database account
needs the same CREATE/ALTER privileges used by the existing assessment initialization.
No existing attendance is deleted or reclassified by initialization.

New attendance saves persist session duration, batch name/ID, optional experiment
label, and planned/actual topics in the same transaction as the hourly attendance
rows. Resaving a session updates its metadata. Shortening its duration removes only
obsolete hour rows linked to that session. The pre-existing period-based totals
continue to work.

Registers calculate attended and recorded/held hours separately for each student.
An unrecorded student/session cell is blank and excluded from the denominator.
Mixed lab marks show present/absent hours, and incomplete recording is marked `*`.
Historical students with saved attendance are retained even if absent from the
current roster. A recorded batch snapshot takes precedence over current membership.

Old lab records without a session link remain separate one-hour columns. They are
not assigned to current batches by guesswork; use All batches to view them. Older
unlabelled attendance for an integrated subject is excluded from both registers
with a notice, because its Theory/Lab type cannot be determined safely. Unlabelled
records for an exclusively theory or exclusively lab subject use that subject type.

Excel includes a register sheet and a full Session Details sheet. Landscape PDF
exports divide wide registers into balanced parts, repeating student identifiers,
headers, whole-range totals, and signature spaces. No marks can be edited in these
read-only register views.

Checks:

```powershell
node --test src/services/attendanceRegister.test.js src/controllers/attendanceRegister.test.js
```

In the frontend project:

```powershell
node --test src/academic/faculty/utils/attendanceRegisterExports.test.js
npm run build
```
