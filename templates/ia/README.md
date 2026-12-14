# IA Word formats

These four source documents preserve the supplied institutional layouts. They are private backend assets, not static download links. The IA template service clears reference answers/questions/marks/mappings and fills subject details for the authenticated faculty allotment. Exam date/month, time, duration, maximum marks and signature areas remain for manual entry. Academic year, credits and category are filled where the original format provides those fields.

Download route: GET /api/academic/faculty-ia-templates/:kind?allocationId=...&ia=IA1 (or IA2). Supported kinds: questionPaper, scheme, scrutiny, assessment. Completed uploads use the existing subject resource repository; new IA uploads must be macro-free DOCX. Historical uploaded files remain viewable.
