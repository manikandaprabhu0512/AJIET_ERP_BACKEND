# Lesson plan approvals

Faculty submit a completed theory or lab plan through `POST /api/academic/faculty-lesson-plan`. The server verifies the authenticated faculty's allotment, validates the content and stores an immutable submitted snapshot with a revision number. Submitted plans are displayed as Pending Approval. While pending, the faculty cannot resubmit or generate replacement theory content. Approved plans remain view-only. Rejected plans can be edited and resubmitted repeatedly, each time creating a new current revision and clearing the previous decision. The faculty includes the revision they corrected; stale corrections are rejected.

HOD Dashboard → Approvals has IA Marks and Lesson Plans categories. The existing IA interface is preserved. Lesson Plans provides status/search filters, a paginated list, complete read-only plan details including teaching modes and supplementary rows, and mandatory remarks for both approval and rejection. HOD identity and department come from the authenticated account and database, never the request body.

Endpoints:

- `GET /api/academic/hod/lesson-plans`: summaries for the signed-in HOD's department.
- `GET /api/academic/hod/lesson-plans/:id`: full submitted snapshot in that department.
- `POST /api/academic/hod/lesson-plans/:id/review`: `{decision: "Approved" | "Rejected", remarks, revision}`.
- Faculty `GET /api/academic/faculty-lesson-plan` returns current status, remarks and revision with the content.

`lesson_plan_approvals` is an additive table created on first use. Existing `faculty_lesson_plans` records are retained and lazily imported when faculty load a plan or the HOD lists prior department submissions. New approval snapshots are canonical in `lesson_plan_approvals`; the older storage is a compatibility source. Imports preserve prior approved/rejected statuses. Review and resubmission use database transactions and row locks; HOD reviews must match the pending revision and cannot overwrite an already reviewed submission.

Faculty refresh approval state every 20 seconds and on window focus. Approved/pending snapshots override outdated local content; local corrections to a rejected revision are preserved. Execution/attendance records remain usable and are separate from editing the approved plan's teaching topics. Existing local drafts are retained until submitted. Unsaved corrections are stored locally as before.

The additive table has been initialized in the connected development database. A real database test exercised submit, list/detail, rejection, correction/resubmission, approval and the faculty lock inside a transaction, then rolled all test submissions/decisions back. Existing saved-record counts were unchanged. Unit tests additionally cover cross-department access, forged approvals, stale reviews and corrections, required remarks and imported approvals.

## In-app notifications

Each new HOD decision inserts a faculty notification in lesson_plan_notifications in the same transaction as the review. The approval/revision/faculty unique key prevents duplicate decision notifications. Notifications retain subject/class/year/type, decision and remarks; they remain available after logout. Faculty-only GET /api/academic/faculty-lesson-plan/notifications returns the most recent 100 and total unread count. POST /api/academic/faculty-lesson-plan/notifications/:id/read marks only the signed-in faculty's notification as read. Existing decisions made before this feature are not backfilled.

The faculty header bell shows notifications and the unread badge. Newly observed unread decisions also produce the existing ten-second top-right toast. Clicking a notification selects the matching subject/class/year/session in Subject Details and marks it read. Both faculty notifications and the HOD pending-lesson-plan bell count refresh every twenty seconds and on focus. HOD pending alerts link directly to Approvals > Lesson Plans. No email is sent. Notification persistence, ownership and read-state SQL were verified using a fake identity in a rolled-back transaction; no test notifications were sent to real faculty.

## Legacy route reconciliation

Only one GET and POST /faculty-lesson-plan registration may exist; the route regression test enforces this. Older academicController exports delegate to the canonical approval controller. If a legacy submission was written after an empty Draft approval placeholder was created, loading or listing promotes only a placeholder whose status is Draft, revision is zero and plan_json is NULL. The import uses a conditional update so approved, rejected, pending and nonempty records are never overwritten. The HOD approval list refreshes on focus and every twenty seconds. Subject 25EC42 was reconciled and verified visible in the owning department queue with all forty lecture entries unchanged.
