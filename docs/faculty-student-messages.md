# Faculty to student messages

Run `node migrations/migrate_faculty_student_messages.js` on each deployed database, then restart the backend. This migration has already been applied to the configured database in this workspace. Deploy the frontend and backend changes together.

Faculty selects one of their actual curriculum allotments, then either the entire enrolled class or selected roster members. The backend derives sender identity from the authenticated session and sender name from stored faculty details. Recipients must match the allocation's department, semester, section and academic year. A single transaction saves the message and an explicit recipient snapshot. Students retain past messages after progressing to a new class.

The composer reviews before sending, reports the actual recipient count, preserves the draft on failure and reuses a request UUID for retries. A unique sender/request key prevents duplicate delivery. Reusing a key for different content is rejected. Message titles are optional (160 characters maximum); bodies require 1-4,000 characters. Text is displayed as plain text.

Students see only recipient records belonging to their authenticated numeric user ID, including on legacy identity URLs. Only the recipient can mark a message as read; read state persists. Notifications refresh on opening a dashboard tab, window focus and every 30 seconds. Faculty sent history shows the immutable class context, recipient list and read count.

All message routes require authentication. Students and HOD cannot send faculty-to-student messages, and faculty cannot access student inboxes. HOD-to-faculty messaging remains separate future work. Subject allotment creation now requires an authenticated HOD from the same department; faculty cannot self-grant messaging access. The frontend sends the HOD session token for that action.

Legacy public global-broadcast handlers have been removed. Existing legacy tables/data are preserved but not exposed through the scoped inbox or copied into the new tables, because those messages have no reliable class recipient scope. UI sample recipients/messages have been removed.

Routes under `/api/academic/messages`:

- GET `/classes`, GET `/classes/:allocation_id/students`: faculty's allotments and eligible student names/USNs.
- POST `/`: faculty-only send; accepts `allocationId`, `recipientMode`, `recipients`, `subject`, `body`, `requestId`.
- GET `/sent`: own faculty history.
- GET `/inbox`: own student inbox.
- POST `/:message_id/read`: recipient-only read marker.

The send route is limited to 30 requests per IP per 15 minutes. Configure Express proxy trust for the actual deployment topology if running behind a reverse proxy.

Validation: service and controller tests cover recipient scope, role restrictions, forged identities, input limits, idempotency, atomic rollback and HOD allotment authorization. Real MySQL and authenticated HTTP checks exercised selected/all-class delivery, inbox isolation, read persistence, history and UTC timestamps inside rollback-only transactions. No test messages were committed to student inboxes.
