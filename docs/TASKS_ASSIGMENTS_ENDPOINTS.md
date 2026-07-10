# Tasks / Assignments Feature — Endpoint Spec

Companion file to `tasks-assignments-feature-spec.md` (business rules/logic live there — this file is API surface only: what's removed, what's staying with changes, and what's new).

Base path: `/api/v1/lecturer/courses/{offering_id}/tasks`

---

## A. Endpoints Removed

| Endpoint | Reason |
|---|---|
| `POST /tasks/{task_id}/marking-guide` | Replaced by the versioned `marking-guides` resource (Section C). Overwrote a single field with no history, no preview, no way to tag past grades to the guide that produced them. |

---

## B. Endpoints Staying — Updated Spec

### B.1 Create Task
```
POST /tasks/{offering_id}/tasks
```
**What changes:** drop `marking_guide_url` and `ai_grading` from the create body — grading config now lives with the marking guide resource, not the task. Add `allow_late_submission`. Task is always created in `draft` status (not settable by client).

**Request body:**
```json
{
  "title": "string",
  "description": "string",
  "due_date": "2026-07-09T17:23:57Z",
  "allow_late_submission": false,
  "session_id": "uuid",
  "questions": []
}
```

**Response 201:**
```json
{
  "message": "string",
  "task": {
    "id": "uuid",
    "offering_id": "uuid",
    "title": "string",
    "description": "string",
    "due_date": "2026-07-09T17:23:57Z",
    "status": "draft",
    "allow_late_submission": false,
    "created_at": "2026-07-09T17:23:57Z"
  }
}
```

**Frontend-important:** `due_date` is not required to create the task (can be added later while still `draft`), but **is** required before `publish` will succeed. `questions` array here can be empty — teacher builds questions after creation via the question endpoints or the generate endpoint.

---

### B.2 List Tasks
```
GET /tasks/{offering_id}/tasks
```
**What changes:** add `status` to the list response so the frontend can show draft/published/closed badges without a second call per task.

**Response 200:**
```json
{
  "tasks": [
    {
      "id": "uuid",
      "title": "string",
      "due_date": "2026-07-09T17:23:57Z",
      "status": "draft",
      "question_count": 0,
      "total_score": 0,
      "allow_late_submission": false
    }
  ]
}
```

**Frontend-important:** `status` drives which actions are shown per row — e.g. "Edit" only visible for `draft`, "View Submissions" only meaningful for `published`/`closed`.

---

### B.3 Get Task
```
GET /tasks/{offering_id}/tasks/{task_id}
```
**What changes:** `status` added. `marking_guide_url` replaced by `active_marking_guide_id` (nullable — null means no guide activated yet). Questions now nested by hierarchy.

**Response 200:**
```json
{
  "id": "uuid",
  "title": "string",
  "description": "string",
  "due_date": "2026-07-09T17:23:57Z",
  "status": "draft",
  "allow_late_submission": false,
  "total_score": 0,
  "active_marking_guide_id": null,
  "questions": [
    {
      "id": "uuid",
      "task_id": "uuid",
      "parent_question_id": null,
      "text": "string",
      "score": 0,
      "sub_questions": [
        { "id": "uuid", "parent_question_id": "uuid", "text": "string", "score": 0 }
      ]
    }
  ]
}
```

**Frontend-important:** render `questions` as Q1/1.1 nested blocks for the teacher's editing view; when rendering the **student**-facing view of a published task, flatten this into one continuous question set (per Section 3 of the main spec — students never see the block structure).

---

### B.4 Update Task
```
PATCH /tasks/{offering_id}/tasks/{task_id}
```
**What changes:** only usable while `status = draft`. `marking_guide_url` and `ai_grading` removed from the body (same reasoning as B.1). `allow_late_submission` **is** editable here regardless of task status (per Section 6 — toggle isn't locked).

**Request body:**
```json
{
  "title": "string",
  "description": "string",
  "due_date": "2026-07-09T17:23:57Z",
  "allow_late_submission": true,
  "session_id": "uuid"
}
```

**Response 200:** same shape as B.1 response.

**Error cases:** 409 if task is `published`/`closed` and the request tries to change `title`, `description`, `due_date`, or `session_id` (only `allow_late_submission` bypasses the lock).

**Frontend-important:** disable all fields except the late-submission toggle once a task is no longer `draft`. Don't just hide the PATCH call behind a disabled UI — the backend enforces this too, so a stale tab shouldn't be able to sneak an edit through.

---

### B.5 Delete Task
```
DELETE /tasks/{offering_id}/tasks/{task_id}
```
**What changes:** only usable while `status = draft`. Once published, a task is permanent (matches immutability rule).

**Error cases:** 409 if task is not `draft`.

---

### B.6 Toggle AI Grading
```
PATCH /tasks/{offering_id}/tasks/{task_id}/ai-grading
```
**What changes:** none structurally — kept as-is. This still controls whether autograding runs at all for the task; it's independent of which marking guide is active. Usable at any task status (a teacher might turn AI grading off after publish if they decide to grade everything manually).

**Request body:** unchanged — `{ "enabled": true }`.

**Frontend-important:** this toggle should be visually tied to marking-guide status — if no marking guide is active yet, enabling this should surface a prompt to create one, since autograding with no active guide has nothing to grade against.

---

### B.7 Create Question
```
POST /tasks/{offering_id}/tasks/{task_id}/questions
```
**What changes:** add `parent_question_id` (nullable) to support Q1 → 1.1 hierarchy. Only usable while `status = draft`.

**Request body:**
```json
{
  "text": "string",
  "score": 0,
  "parent_question_id": null
}
```

**Response 201:** mirrors the field additions above.

**Frontend-important:** creating a main question (`parent_question_id: null`) should prompt immediately for at least one sub-question in the UI — the backend doesn't block a parentless-child-free question from existing mid-edit, but publish (B... see A.1 in new endpoints) should validate every main question has ≥1 sub-question before allowing publish.

---

### B.8 Update Question / B.9 Delete Question
```
PATCH /tasks/{offering_id}/tasks/{task_id}/questions/{question_id}
DELETE /tasks/{offering_id}/tasks/{task_id}/questions/{question_id}
```
**What changes:** both restricted to `status = draft` only. No field changes otherwise.

**Error cases:** 409 if task is not `draft`.

---

### B.10 List Submissions
```
GET /tasks/{offering_id}/tasks/{task_id}/submissions
```
**What changes:** add `is_late` to each row and as an optional query filter, alongside the existing `graded` filter.

**Query params:** `graded` (existing), `is_late` (new, optional boolean).

**Response 200:**
```json
{
  "submissions": [
    {
      "id": "uuid",
      "student_id": "uuid",
      "student_name": "string",
      "submitted_at": "2026-07-09T17:23:57Z",
      "is_late": false,
      "total_score": 0,
      "grading_status": "ungraded"
    }
  ]
}
```

**Frontend-important:** `grading_status` now has 4 possible values (`ungraded | ai_graded | approved | manually_adjusted`) instead of 2 — the teacher's submission table filter/badge logic needs to account for all four, not just graded/ungraded.

---

### B.11 Get Submission
```
GET /tasks/{offering_id}/tasks/{task_id}/submissions/{submission_id}
```
**What changes:** response now includes the full breakdown structure (Section 5 of main spec) instead of just `total_score`.

**Response 200:**
```json
{
  "id": "uuid",
  "task_id": "uuid",
  "student_id": "uuid",
  "submitted_at": "2026-07-09T17:23:57Z",
  "is_late": false,
  "grading_status": "ai_graded",
  "marking_guide_id": "uuid",
  "total_score": 45,
  "max_score": 50,
  "graded_at": "2026-07-09T17:23:57Z",
  "breakdown": [
    {
      "question": "Q1",
      "total": 10,
      "max": 20,
      "sub_scores": [
        { "sub": "1.1", "ai_score": 3, "real_score": 3, "max": 5 }
      ]
    }
  ]
}
```

**Frontend-important:** this is the payload for the teacher's grading-review screen — render `ai_score` vs `real_score` side by side per sub-question so the teacher can see at a glance where they diverge before approving or editing.

---

### B.12 Grade Submission (manual override)
```
PATCH /tasks/{offering_id}/tasks/{task_id}/submissions/{submission_id}/grade
```
**What changes:** `grades` array now targets sub-questions and writes to `real_score` specifically (not a single generic `score`). Using this endpoint on any sub-question sets the submission's `grading_status` to `manually_adjusted`.

**Request body:**
```json
{
  "grades": [
    { "sub_question_id": "uuid", "real_score": 4, "feedback": "string" }
  ]
}
```

**Response 200:** same shape as B.11.

**Frontend-important:** this is the "escape hatch" — the UI should let a teacher edit a single sub-score inline without leaving the approve screen; each edit fires this endpoint for just that sub-question rather than resubmitting the whole breakdown.

---

### B.13 Approve AI Grades
```
POST /tasks/{offering_id}/tasks/{task_id}/submissions/approve-ai-grades
```
**What changes:** clarified behavior only, no schema change — this endpoint must copy `ai_score → real_score` for every sub-question across the given `submission_ids`, and set `grading_status = approved` on each. This is a bulk action; the frontend should offer "select all ungraded/ai_graded" + approve as one click.

**Request body:** unchanged — `{ "submission_ids": ["uuid"] }`.

**Response 200:** unchanged — `{ "message": "string", "approved": 0 }`.

---

## C. New Endpoints

### C.1 Publish Task
```
POST /tasks/{offering_id}/tasks/{task_id}/publish
```
**Purpose:** `draft → published`. One-way action.
**Preconditions:** `status = draft`, `due_date` set, ≥1 main question, every main question has ≥1 sub-question.
**Request body:** none.
**Response 200:**
```json
{
  "message": "string",
  "task": { "id": "uuid", "status": "published", "published_at": "2026-07-09T17:23:57Z" }
}
```
**Error cases:** 409 not draft, 422 missing due_date / no questions / question missing sub-questions.
**Frontend-important:** show a pre-publish checklist (due date set? questions complete? marking guide ready — optional but worth flagging if missing) before enabling the Publish button, so the teacher isn't surprised by a 422.

---

### C.2 Generate Questions (AI)
```
POST /tasks/{offering_id}/tasks/{task_id}/questions/generate
```
**Purpose:** text/file → generated question JSON, preview only, not persisted.
**Preconditions:** `status = draft`.
**Request body:** `{ "source_text": "string" }` or `{ "file_url": "string" }` (exactly one).
**Response 200:**
```json
{
  "questions": [
    { "text": "string", "score": 0, "sub_questions": [ { "text": "string", "score": 0 } ] }
  ]
}
```
**Error cases:** 422 both/neither source provided, 422 parse failure.
**Frontend-important:** render the returned JSON directly into the same editable question-block UI used for manual creation — the teacher edits in place, nothing is saved until they explicitly save each block via B.7. Make it visually obvious these are unsaved/generated so the teacher doesn't assume they're already persisted.

---

### C.3 Upload/Create Marking Guide
```
POST /tasks/{offering_id}/tasks/{task_id}/marking-guides
```
**Purpose:** new guide version, via upload (auto-parsed) or manual fields. Preview only — not activated automatically.
**Request body (upload):** `{ "file_url": "string" }`
**Request body (manual):** `{ "sub_answers": [ { "sub_question_id": "uuid", "sample_answer": "string", "marking_note": "string" } ] }`
**Response 201:**
```json
{
  "message": "string",
  "marking_guide": { "id": "uuid", "task_id": "uuid", "file_url": "string", "parsed_json": {}, "status": "pending_preview", "created_at": "2026-07-09T17:23:57Z" }
}
```
**Error cases:** 422 parse failure (returns partial `parsed_json` + `needs_review: true` rather than hard failing).
**Frontend-important:** after this call, show the parsed guide per sub-question next to each question block so the teacher can correct anything before activating — this is the "preview" step. The Activate button (C.4) should be separate and clearly distinct from Save/Upload so a teacher can't accidentally make a half-checked guide live.

---

### C.4 List Marking Guide Versions
```
GET /tasks/{offering_id}/tasks/{task_id}/marking-guides
```
**Response 200:**
```json
{
  "marking_guides": [
    { "id": "uuid", "status": "active", "created_at": "2026-07-09T17:23:57Z" },
    { "id": "uuid", "status": "archived", "created_at": "2026-07-01T09:00:00Z" }
  ]
}
```
**Frontend-important:** powers a simple version history list — teacher can see what's active, what's archived, and drill into any past version read-only.

---

### C.5 Activate Marking Guide
```
POST /tasks/{offering_id}/tasks/{task_id}/marking-guides/{guide_id}/activate
```
**Preconditions:** guide belongs to task, not already active.
**Request body:** none.
**Response 200:** `{ "message": "string", "marking_guide": { "id": "uuid", "status": "active" } }`
**Error cases:** 404 not found, 409 already active.
**Frontend-important:** activating a new guide does **not** touch existing grades — make this explicit in the confirmation dialog ("This won't change grades already given. Use Regrade to re-run grading with this guide.") so teachers don't assume it's retroactive.

---

### C.6 Regrade Submissions
```
POST /tasks/{offering_id}/tasks/{task_id}/submissions/regrade
```
**Purpose:** explicit re-run of autograding against the currently active guide.
**Request body:** `{ "submission_ids": ["uuid"] }`
**Response 200:** `{ "message": "string", "queued": 0 }`
**Frontend-important:** produces a new `ai_score` only — `real_score`/`approved` status from before is untouched until the teacher approves again. Surface this as a background job (queued → processing → done) rather than a blocking call, especially for bulk regrades across a whole cohort.
