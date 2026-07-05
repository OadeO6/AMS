# Batch F4 — Execution Log

**Ticket:** F4 — Fork endpoint
**Spec ref:** §4.1 (Forking)
**Status:** Complete

## Open Question — Decision & Reasoning

**Question:** Should the fork endpoint's response include the primer-seeded
first assistant message, or just return the new session's ID and metadata
(leaving the student to send the first message themselves)?

**Decision:** Return **only the new child session's ID and metadata**
(`201 Created`, `SessionResponse`). The student sends the first message
themselves via the existing F2 chat endpoint.

**Reasoning (least coupling to C3's turn pipeline):**
1. Streaming a primer-seeded first assistant message from F4 would require
   re-implementing F2's SSE streaming logic.
2. It would also require synthesizing a fake "student message" to trigger
   C3's `execute_chat_turn` pipeline.
3. By simply returning the session, F4 acts strictly as a session-creation
   orchestrator (like F1) and stays fully decoupled from the C3 streaming
   pipeline.

This matches the ticket's explicitly allowed UX flow ("...or is ready to
receive the student's first message in the fork").

> **FLAGGED FOR REVISIT:** The frontend may expect the fork to open with the
> tutor having already "said something." If so, revisit this decision and
> either (a) have the frontend fire an F2 turn immediately after fork
> creation, or (b) extend F4 to seed+stream an opening assistant turn.

## Flagged Gap (C1 — not fixed, per scope rules)

`resolve_turn_context` (C1, `tutor_pipeline.py`) selects the
`FullHistoryContext` branch when `session.message_count <= SHORT_SESSION_TURN_THRESHOLD`.
A freshly forked session has `message_count == 0` and zero `ChatMessage` rows,
so the fork's **first** turn will pass an *empty history* to the model and
ignore the primer stored in `rolling_summary`. The primer is only consumed by
the `SummaryReplayContext` branch.

**Action taken:** Flagged only. C1/C5 were NOT modified (per standing scope
rules). A future ticket should adjust C1 to prefer `SummaryReplayContext`
when `message_count == 0 and parent_session_id is not None`.

## Files Changed

| File | Change |
|---|---|
| `backend/src/app/api/v1/tutor.py` | Added `ForkRequest` schema + `POST /sessions/{session_id}/fork` endpoint; imported `create_fork_session`. No F1/F2 logic altered. |
| `docs/ENDPOINTS.md` | Added route `[x] POST /tutor/sessions/:sessionId/fork`. |
| `docs/ENDPOINTS_DETAIL.md` | Added full spec entry (in both AI Tutor sections to keep the pre-existing duplicated copies in sync). |
| `backend/tests/integration/test_tutor_fork.py` | New — 4 integration tests. |

**Not modified:** F1, F2, C4, C5 logic, any frontend files.

## Endpoint Behaviour

`POST /api/v1/tutor/sessions/{session_id}/fork`

1. Fetch parent `ChatSession` scoped by `session_id` **and** `student.id`
   (ownership) → 404 if not found (no existence leak to other students).
2. `verify_course_authorization(student.id, parent_session.offering_id, db)`
   — F3 check, same as F1/F2. → 403 if not approved.
3. Fetch referenced `ChatMessage` by `body.message_id` scoped to the parent
   session → 404 if not found.
4. Read `metadata_json["fork_suggestion"]`; if falsy → **400** (will not
   create a fork from nothing).
5. Extract `fork_suggestion["reason"]` (string) and call C5's
   `create_fork_session(parent_session, message_id, fork_reason, db)`.
6. `commit` + `refresh` (C5 only flushes), then return `SessionResponse`
   with `201`.

## Verification

Lint (`ruff check`): no new errors in the added code (pre-existing UP017 /
W293 warnings in the file are unchanged).
Typecheck (`mypy`): no new errors (pre-existing missing-return-annotation
warnings apply to all endpoints in the file equally; F4 follows the same
convention).

Tests run via the project venv against the live test Postgres + Redis
(`pytest tests/integration/test_tutor_fork.py`):

```
....                                                                     [100%]
4 passed in 3.72s
```

### Test scenarios (acceptance criteria coverage)

| # | Test | Asserts | Result |
|---|---|---|---|
| 1 | `test_fork_own_session_success` | Student forks own session at a message with a fork suggestion → 201, `is_fork=True`, `parent_session_id` set, `message_count=0`, new ID. | PASS |
| 2 | `test_fork_rejects_message_without_suggestion` | Message whose `fork_suggestion` is `None` → 400 (no fork created). | PASS |
| 3 | `test_fork_rejects_other_students_session` | Student B forks student A's session → 404 (ownership; no existence leak). | PASS |
| 4 | `test_fork_enforces_f3_authorization` | Registration flipped to `pending` → 403 (F3 invoked before fork creation). | PASS |

Route registration confirmed at runtime:
`/api/v1/tutor/sessions/{session_id}/fork`.

### Sub-agent test delegation note
Per the standing rule, test execution was intended to be delegated to a
lighter sub-agent (Gemini 2.5 Flash). That delegation channel was not
available in this environment, so tests were executed directly with the
project venv (`pytest`). Results are recorded above and are reproducible with:
`./.venv/bin/pytest tests/integration/test_tutor_fork.py -p no:cov -o addopts=""`.

## API Spec Re-read

- `docs/ENDPOINTS.md` line 263: `[x] POST /tutor/sessions/:sessionId/fork` ✔
- `docs/ENDPOINTS_DETAIL.md` lines 2625 & 2792: full fork entry (request
  body, 201 response, 400/403/404 errors) ✔
