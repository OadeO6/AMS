# Tasks / Assignments Feature — Spec

Status: Locked for build
Scope: Additions/changes to the existing `lecturer/courses/{offering_id}/tasks` API only. No unrelated features included.

---

## 1. Task Lifecycle

States: `draft → published → closed`

- **draft** — task exists, questions can be freely added/edited/deleted, marking guide can be uploaded/previewed. Not visible to students.
- **published** — task is live, visible to students. Task and its questions become **immutable** (no edit endpoints allowed once published). Requires a `due_date` to be set before publishing.
- **closed** — implied by `due_date` passing (derived, not a separate action) unless `allow_late_submission` is true, in which case late submissions are still accepted and flagged.

Rules:
- Editing a task or its questions is only possible in `draft` state.
- To change a published task, teacher must create a **new task** — no in-place edits post-publish.
- Publishing is a distinct action (`POST /tasks/{task_id}/publish`), not a field update via PATCH.

---

## 2. Question Structure

- Two-level hierarchy: **Main Question** (Q1, Q2 ...) → **Sub-question** (1.1, 1.2 ...).
- Every main question has at least one sub-question, even if there's conceptually only one part (keeps the model consistent — no special-casing).
- Each **sub-question** carries its own `score` (marks). Main question score = sum of its sub-question scores (derived, not stored separately).
- Relationship stored via `parent_question_id` (nullable) on the question record — sub-questions reference their parent main question.

### Question Creation (two paths)
1. **Manual** — teacher creates question/sub-question blocks directly via existing create/update/delete question endpoints.
2. **AI-generated** — teacher provides simple text or uploads a file → system generates a structured JSON set of question blocks → teacher previews/edits before they're actually saved as real questions.
   - Needs new endpoint: `POST /tasks/{task_id}/questions/generate` → input `{source_text}` or `{file_url}` → returns generated question JSON (not yet persisted).
   - Teacher edits the returned JSON on the frontend, then commits via the existing question create endpoints.

---

## 3. Students — Submission View

- Students **never** see the Q1/1.1 block-by-block structure — that breakdown exists only to simplify question creation for the teacher.
- Students see the task as one full combined question set.
- Students submit **exactly one file** (no per-question answer boxes).
- **No parsing of student submissions.** The raw file is sent directly to the autograder as-is. No pre-processing, no splitting, no OCR pipeline on the student side.

---

## 4. Marking Guide

Marking guides are **versioned**, not overwritten. This is the most important structural change from the current API.

- New resource: `marking_guides` (not just a `marking_guide_url` string field on the task).
- Each guide record: `id, task_id, file_url, parsed_json, status (pending_preview | active | archived), created_at`.
- Two ways to build a guide:
  1. **Upload a document** → system parses it automatically into structured sample answers + marking notes per sub-question → teacher previews the parse.
  2. **Manual fill** — teacher fills a `sample_answer` field (and optional `marking_note`) under each sub-question directly, no upload needed.
- Upload endpoint returns the parsed preview but does **not** activate it automatically: `POST /tasks/{task_id}/marking-guides` → `{id, parsed_json, status: "pending_preview"}`.
- Separate activation step: `POST /tasks/{task_id}/marking-guides/{guide_id}/activate` — sets this guide `active`, sets any prior active guide to `archived` (never deleted).
- **Marking guides cannot be edited once created.** To change one, create a new guide and activate it (same immutability principle as tasks).

### Versioning Rule (grading consistency)
- Grading always uses whichever guide is **active at the moment grading runs** — submission time is irrelevant.
- Every grade record stores the `marking_guide_id` that was actually used to produce it.
- **Applying a new guide never triggers automatic regrading.** Past grades stay exactly as they are, permanently tagged with the guide version that produced them.
- Regrading existing submissions against a new guide is only ever an explicit teacher action (e.g. a "Regrade with current guide" button/endpoint), never implicit.

---

## 5. Autograding & Scoring

- Autograding is linked directly to the **active marking guide** for the task.
- Two scores exist per submission, per sub-question:
  - `ai_score` — produced by the autograder.
  - `real_score` — the official score shown to the student.
- Submission `grading_status`: `ungraded | ai_graded | approved | manually_adjusted`.
- **Approval flow (per-submission, with override):**
  - Teacher reviews AI breakdown, clicks **Approve** → `ai_score` is copied to `real_score` across the whole submission in one action, status → `approved`.
  - `POST .../submissions/approve-ai-grades` (existing endpoint) should perform exactly this copy for the given `submission_ids`.
  - If the teacher disagrees with any individual sub-score, they edit that number directly → that submission's status → `manually_adjusted` (existing `PATCH .../submissions/{id}/grade` endpoint is the manual-override path).
  - No separate per-sub-question approval workflow — one approve action + direct-edit escape hatch is sufficient.
- Trigger point for autograding needs to be explicit: either fired automatically the moment a student's file is submitted (if `ai_grading` is enabled on the task), or via an explicit trigger endpoint. This must be confirmed/clarified with whoever owns the submission-upload endpoint — it's the missing link between "file submitted" and "AI score exists."

### Score Breakdown Shape

```json
{
  "submission_id": "abc123",
  "marking_guide_id": "mg_v2",
  "total_score": 45,
  "max_score": 50,
  "status": "ai_graded",
  "breakdown": [
    {
      "question": "Q1",
      "total": 10,
      "max": 20,
      "sub_scores": [
        { "sub": "1.1", "ai_score": 3, "real_score": 3, "max": 5 },
        { "sub": "1.2", "ai_score": 2, "real_score": 2, "max": 5 },
        { "sub": "1.3", "ai_score": 0, "real_score": 0, "max": 5 },
        { "sub": "1.4", "ai_score": 5, "real_score": 5, "max": 5 }
      ]
    },
    {
      "question": "Q2",
      "total": 35,
      "max": 30,
      "sub_scores": []
    }
  ]
}
```

---

## 6. Late Submissions

- Task-level toggle: `allow_late_submission` (boolean) — can be turned on/off at any time by the teacher, not locked at publish.
- At the moment a student submits:
  - If `submitted_at <= due_date` → normal, `is_late = false`.
  - If `submitted_at > due_date` and toggle is **off** → submission blocked.
  - If `submitted_at > due_date` and toggle is **on** → submission allowed, `is_late = true` stored on that submission.
- `is_late` is decided once, at submission time, and stored permanently on the submission record. Toggling `allow_late_submission` afterward does not retroactively change existing submissions' flags.

---

## 7. Summary of Required API Changes

| Area | Change |
|---|---|
| Task | Add `status` field (`draft/published/closed`), add `allow_late_submission` boolean |
| Task | New endpoint: `POST /tasks/{task_id}/publish` |
| Task/Question edits | Restrict edit endpoints to `draft` status only |
| Question | Add `parent_question_id` (nullable) for main → sub-question hierarchy |
| Question | New endpoint: `POST /tasks/{task_id}/questions/generate` (AI generation, returns preview JSON, not persisted) |
| Marking Guide | Replace flat `marking_guide_url` field with versioned `marking_guides` resource |
| Marking Guide | New endpoints: `POST /tasks/{task_id}/marking-guides` (upload + preview), `POST /tasks/{task_id}/marking-guides/{guide_id}/activate` |
| Grading | Grade records store both `ai_score` and `real_score` per sub-question, plus `marking_guide_id` used |
| Grading | `approve-ai-grades` copies `ai_score → real_score` per submission |
| Grading | Confirm/define autograding trigger point tied to submission upload |
| Submission | Add `is_late` boolean, computed and stored at submission time |

---

## 8. Endpoints to Remove

| Endpoint | Reason for removal |
|---|---|
| `POST /tasks/{task_id}/marking-guide` | Replaced entirely by the versioned `marking-guides` resource (Section 4). This endpoint overwrites a single `marking_guide_url` field with no history, no preview step, and no way to tag past grades to the guide that produced them — incompatible with the versioning rule. Replaced by `POST /tasks/{task_id}/marking-guides` + `POST /tasks/{task_id}/marking-guides/{guide_id}/activate`. |

No other existing endpoints need to be deleted — the rest are modified in place (see Section 7) or restricted by state (edits locked to `draft`), not removed.

Note: `marking_guide_url` should also be dropped from the `POST /tasks` and `PATCH /tasks/{task_id}` request/response bodies, since the guide now lives in its own resource rather than as a field on the task.

---

## 9. New Endpoints — Detailed Specs

### 9.1 Publish Task
```
POST /api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/publish
```
- **Purpose:** Moves task from `draft` → `published`. One-way action, not a field update.
- **Preconditions:** Task must be in `draft` status. Task must have `due_date` set. Task must have at least one question.
- **Request body:** none.
- **Response 200:**
```json
{
  "message": "string",
  "task": {
    "id": "uuid",
    "status": "published",
    "published_at": "2026-07-09T17:23:57Z"
  }
}
```
- **Error cases:** 409 if task is not in `draft`, 422 if `due_date` missing or no questions exist.

---

### 9.2 Generate Questions (AI)
```
POST /api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/questions/generate
```
- **Purpose:** Takes raw text or an uploaded file and returns a generated set of question blocks for teacher review. Does **not** persist anything — teacher edits the result, then saves via the existing `POST .../questions` endpoint(s).
- **Preconditions:** Task must be in `draft` status.
- **Request body:**
```json
{
  "source_text": "string",
  "file_url": "string"
}
```
(one of `source_text` or `file_url` required, not both)
- **Response 200:**
```json
{
  "questions": [
    {
      "text": "string",
      "score": 0,
      "sub_questions": [
        { "text": "string", "score": 0 }
      ]
    }
  ]
}
```
- **Error cases:** 422 if neither `source_text` nor `file_url` provided, 422 if file cannot be parsed.

---

### 9.3 Upload Marking Guide (new version)
```
POST /api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/marking-guides
```
- **Purpose:** Creates a new marking guide version, either from an uploaded document (auto-parsed) or from manual fields. Returns a preview — does not activate automatically.
- **Preconditions:** None on task status (guides can be prepared before or after publish, but activation determines when they take effect).
- **Request body (upload path):**
```json
{
  "file_url": "string"
}
```
- **Request body (manual path):**
```json
{
  "sub_answers": [
    { "sub_question_id": "uuid", "sample_answer": "string", "marking_note": "string" }
  ]
}
```
- **Response 201:**
```json
{
  "message": "string",
  "marking_guide": {
    "id": "uuid",
    "task_id": "uuid",
    "file_url": "string",
    "parsed_json": {},
    "status": "pending_preview",
    "created_at": "2026-07-09T17:23:57Z"
  }
}
```
- **Error cases:** 422 if upload fails to parse (returns partial `parsed_json` with a `needs_review` flag rather than hard-failing, so teacher can still manually complete it).

---

### 9.4 List Marking Guide Versions
```
GET /api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/marking-guides
```
- **Purpose:** Lets teacher see guide history (pending, active, archived) for the task.
- **Response 200:**
```json
{
  "marking_guides": [
    { "id": "uuid", "status": "active", "created_at": "2026-07-09T17:23:57Z" },
    { "id": "uuid", "status": "archived", "created_at": "2026-07-01T09:00:00Z" }
  ]
}
```

---

### 9.5 Activate Marking Guide
```
POST /api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/marking-guides/{guide_id}/activate
```
- **Purpose:** Makes this guide version the one used for all future autograding on this task. Sets any currently active guide to `archived` (never deleted).
- **Preconditions:** Guide must belong to the given task and not already be `active`.
- **Request body:** none.
- **Response 200:**
```json
{
  "message": "string",
  "marking_guide": { "id": "uuid", "status": "active" }
}
```
- **Error cases:** 404 if guide not found for this task, 409 if already active.

---

### 9.6 Regrade Submissions (explicit action)
```
POST /api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/submissions/regrade
```
- **Purpose:** Explicit, teacher-triggered re-run of autograding against the currently active marking guide. Never happens automatically when a new guide is activated (Section 4 versioning rule).
- **Request body:**
```json
{
  "submission_ids": ["uuid"]
}
```
- **Response 200:**
```json
{
  "message": "string",
  "queued": 0
}
```
- **Notes:** Produces a new `ai_score` breakdown tagged with the current active `marking_guide_id`; does not touch `real_score` until teacher approves again. Prior grade history is preserved, not overwritten.
