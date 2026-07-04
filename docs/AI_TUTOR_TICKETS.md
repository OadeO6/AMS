# AI Tutor Module — Implementation Tickets

**Source spec:** `ai_tutor_technical_spec.md` (v1.2)
**Purpose:** Break the spec into individually assignable, individually testable tickets. Each ticket lists its spec references, what it depends on, and what "done" looks like — so it can be pasted into a tracker as-is.

**Suggested sequencing:** Epics are ordered so that each one only depends on epics above it. Within an epic, tickets are mostly parallelizable once their own dependencies are met — noted per ticket.

---

## Epic 0 — Decommission Legacy AI Tutor
*Must run to completion before Epic A starts. A previous AI tutor implementation exists and was poorly built — it must be found and removed cleanly before the new one is laid down, or the new schema/routes/config will collide with or sit on top of leftover cruft.*

### 0.1 Inventory the legacy implementation
- **Spec ref:** N/A — this predates the spec; the spec describes what should exist going forward, not what currently does.
- **Description:** Discovery only. No deletions in this ticket. Search the codebase and infrastructure for anything belonging to the old AI tutor and produce a written inventory covering:
  - **Code:** models, routers, services, background jobs/workers, and any frontend code that calls tutor-related endpoints.
  - **Database:** tables, columns on shared tables (e.g. a `tutor_enabled` flag bolted onto `courses` or similar), and any Alembic migrations that created them.
  - **Config:** env vars, settings entries, API keys (Gemini or otherwise) tied to the old system.
  - **External resources:** anything living outside this codebase that the old system created and left behind — e.g. Gemini File Search stores, uploaded Files API documents, or any other provider-side objects that will keep costing quota/storage if not cleaned up.
  - **Naming collisions:** anything with a name likely to clash with the new `tutor_*` tables/settings in the spec (e.g. an old table already called `tutor_sessions`).
- **Tasks:**
  - Grep/search the codebase for obvious markers (`tutor`, `gemini`, `chat_session`, etc.) and trace each hit to its owning module.
  - Check Alembic migration history for anything tutor-related.
  - Check `config.py`/env for old keys.
  - If credentials/API access allow, check the Gemini project console for orphaned stores/files tied to the old system.
- **Acceptance criteria:** A written inventory document (table or list form) covering all five categories above, with enough detail that someone could write a removal PR from it without re-investigating. **No code, migrations, or data are deleted in this ticket.**
- **Dependencies:** None. Can start immediately, in parallel with nothing else — it should run first, alone.

### 0.2 Human review & removal sign-off
- **Description:** Not an agent-executed ticket — a checkpoint. You (or whoever owns the DB) review the 0.1 inventory and explicitly approve what gets removed, especially anything involving data loss (dropping tables/columns that might hold real student conversation history) or destructive external calls (deleting Gemini-side stores). Call out anything in the inventory you want *kept* or migrated rather than deleted.
- **Acceptance criteria:** Explicit written sign-off against the 0.1 inventory before 0.3 starts.
- **Dependencies:** 0.1.

### 0.3 Remove the legacy implementation
- **Description:** Execute the approved removal plan from 0.2. Delete legacy code (models, routers, services, jobs, dead frontend calls), write an Alembic migration to drop legacy tables/columns, remove legacy config/env entries, and clean up any orphaned external resources (Gemini stores/files) that were approved for deletion in 0.2.
- **Tasks:**
  - Remove code first, confirm the app still boots and existing (non-tutor) tests pass.
  - Write and review the drop-migration separately from any new-schema migration in A1 — don't combine them, so either can be reverted independently.
  - Clean up external resources last, after the DB/code removal is confirmed safe.
- **Acceptance criteria:**
  - Nothing in the codebase or DB schema matches the 0.1 inventory except items explicitly marked "keep" in 0.2.
  - App boots clean; no dangling imports or references to removed modules.
  - Drop-migration applies and reverts cleanly on a schema copy.
  - Any external resources marked for deletion in 0.2 are confirmed gone.
- **Dependencies:** 0.1, 0.2.

---

## Epic A — Foundational Data Layer
*Nothing else can be built until this lands. Depends on Epic 0 being fully complete — A1's migration should land on a schema that's already been cleared of legacy tutor tables, not alongside them.*

### A1. Add `tutor_*` SQLAlchemy models + Alembic migration
- **Spec ref:** §7 (Data Model)
- **Description:** Create `src/app/models/tutor.py` with `ChatSession`, `ChatMessage`, `CourseFileSearchStore`, `MaterialIndexStatus`, `GeminiUsageLog` exactly as specced. Confirm the real column names/types of `users.id`, `course_offerings.id`, `courses.id`, `materials.id` in the existing codebase before writing FKs — the spec assumes UUID PKs; verify before committing.
- **Tasks:**
  - Write the five model classes.
  - Generate and review the Alembic migration (don't autogenerate blindly — check FK `ondelete` behavior matches spec).
  - Add indexes as specced (`student_id`, `offering_id`, `session_id`, etc.).
- **Acceptance criteria:**
  - Migration applies cleanly to a copy of the current schema and is reversible (`downgrade` works).
  - All FKs resolve to real existing tables/columns.
  - `ChatSession.parent` self-referential relationship loads correctly in a quick REPL test.
- **Dependencies:** None.

### A2. Add Gemini-related config settings
- **Spec ref:** §7 (New config values), §3 ("Model as config")
- **Description:** Add all `GEMINI_*` settings to `config.py` with the defaults listed in the spec. Add `GEMINI_API_KEY` if not already present.
- **Acceptance criteria:** Settings load from env with documented defaults; no other module hardcodes a model string, tier name, or timing constant that belongs here.
- **Dependencies:** None (can run parallel to A1).

---

## Epic B — Gemini Integration Core
*The plumbing every feature calls through.*

### B1. `GeminiClientWrapper` skeleton
- **Spec ref:** §3 (Architecture, Components table), §4.2 (state delivery)
- **Description:** Single class that is the *only* code in the system permitted to call the `google-genai` SDK. Wraps the Interactions API (`stream=True`), accepts a `TurnContext` (one of the three variants from §4.2) and returns a streamed response plus the resulting `interaction_id`/token counts for logging.
- **Tasks:**
  - Define `TurnContext` types: `PreviousInteractionContext`, `SummaryReplayContext`, `FullHistoryContext` (referenced in §4.2 but not fully typed in the spec — formalize here).
  - Implement request construction for chat turns, including attaching the File Search tool (§5) and `get_course_outline` function tool (§5.4) to every chat-turn call.
  - Surface raw status codes / headers back to the caller (needed by B2).
- **Acceptance criteria:** Given a mocked `google-genai` client, wrapper correctly builds requests for all three `TurnContext` variants and correctly propagates streamed chunks + final interaction metadata.
- **Dependencies:** A1 (needs model types to reference), A2.

### B2. `GeminiRateLimiter`
- **Spec ref:** §6 (Rate Limits, Quotas & Error Handling)
- **Description:** Implement `acquire()` and `report_result()` per the spec skeleton. Adaptive backoff driven by real 429s/headers, not fixed RPM. Fair round-robin queuing across sessions.
- **Tasks:**
  - Implement queue with `priority` support and `MAX_QUEUE_WAIT_SECONDS` timeout → `QuotaExhausted`.
  - Implement circuit breaker: `CIRCUIT_BREAKER_THRESHOLD` consecutive failures → cooldown for `CIRCUIT_BREAKER_COOLDOWN_SECONDS`.
  - Implement tier-aware behavior switch on `GEMINI_TIER`.
- **Acceptance criteria:**
  - Unit tests simulate a burst of concurrent callers and verify fair ordering (no single session monopolizes slots).
  - Simulated repeated 429s trip the circuit breaker and it recovers after cooldown.
  - Switching `GEMINI_TIER` in test config visibly changes queue depth/backoff without code changes.
- **Dependencies:** A2.

### B3. Wire `GeminiClientWrapper` → `GeminiRateLimiter` → `GeminiUsageLog`
- **Spec ref:** §6 ("Single chokepoint", "Usage logging")
- **Description:** Every outbound call from B1 passes through B2's `acquire()`/`report_result()`, and every call outcome (success or failure) is written to `GeminiUsageLog` (session_id, call_type, status_code, was_rate_limited, token counts).
- **Acceptance criteria:** Integration test — a chat turn, an outline-tool call, and an ingestion call each produce exactly one `GeminiUsageLog` row with correct `call_type`.
- **Dependencies:** A1, B1, B2.

---

## Epic C — Session & State Management
*The core conversational logic.*

### C1. `resolve_turn_context()`
- **Spec ref:** §4.2 (decision table + skeleton)
- **Description:** Implement the three-way decision logic exactly as ordered in the spec: retention-window check → short-session full-history check → summary replay fallback.
- **Acceptance criteria:** Unit tests cover all three branches plus the edge case of a Gemini "not found" response on a `previous_interaction_id` call correctly falling back to summary replay mid-request (not just pre-emptively via timestamp).
- **Dependencies:** A1, B1.

### C2. `maintain_rolling_summary()`
- **Spec ref:** §4.2 (skeleton), §4.1 (fork primer depends on this)
- **Description:** Runs after every persisted turn. Inline-append strategy for the first N turns, periodic Gemini re-summarization every `SUMMARY_COMPACT_INTERVAL` turns, hard cap of `SUMMARY_STALENESS_TURNS` turns behind.
- **Acceptance criteria:** Given a simulated 25-turn session, `rolling_summary` is re-compacted on schedule and is never more than `SUMMARY_STALENESS_TURNS` turns stale at any point checked.
- **Dependencies:** A1, B1 (re-summarization is itself a Gemini call — must go through B3, tagged `call_type="summary"`).

### C3. Turn persistence pipeline
- **Spec ref:** §4.2 ("Hard requirement"), §7 (`ChatMessage`)
- **Description:** Orchestrates a single chat turn end-to-end: call `resolve_turn_context` → call `GeminiClientWrapper` → persist both the student message and tutor response to `ChatMessage` → update `ChatSession.last_gemini_interaction_id`, `last_interaction_at`, `message_count` → call `maintain_rolling_summary`.
- **Acceptance criteria:** Postgres has a complete, ordered transcript after the call regardless of which `TurnContext` strategy fired. Verified by killing the Gemini interaction ID mid-test (simulate expiry) and confirming no message loss.
- **Dependencies:** C1, C2.

### C4. Structured fork-suggestion parsing
- **Spec ref:** §2 ("fork suggestion" mention), §4.1
- **Description:** Parse the model's structured `topic`/`reason` fork-suggestion field out of the tutor response (function-calling/structured output, not free text) and attach it to `ChatMessage.metadata_json`.
- **Acceptance criteria:** A mocked model response containing a fork suggestion is correctly extracted and stored; a response without one leaves the field null without erroring.
- **Dependencies:** B1, C3.

### C5. `build_fork_primer()` + fork session creation
- **Spec ref:** §4.1, §4.2 (skeleton)
- **Description:** When a student accepts a fork suggestion, create a new `ChatSession` with `parent_session_id`, `fork_origin_message_id`, `fork_reason` set. Build the primer from `parent_session.rolling_summary` + the origin message content + the stated fork reason. Seed the new session's first Gemini call with this primer (not the parent's full history, not `previous_interaction_id`).
- **Acceptance criteria:** New session has no `last_gemini_interaction_id` inherited from parent; its first turn's context is demonstrably short (primer-sized, not full parent transcript) while still referencing the originating topic correctly in a manual QA pass. Parent session's row is unmodified (no writes to parent except normal turn activity).
- **Dependencies:** C3, C4.

---

## Epic D — Course Materials & File Search
*Can start in parallel with Epic C once Epic A/B land.*

### D1. `CourseFileSearchStore` provisioning
- **Spec ref:** §5.1, §5.3
- **Description:** On first material upload for a `CourseOffering` (or via an admin/backfill action), create the Gemini File Search store and persist `gemini_store_name` to `CourseFileSearchStore`. One store per offering per the §5.3 decision.
- **Acceptance criteria:** Idempotent — calling twice for the same offering does not create a duplicate store (unique constraint on `offering_id` is respected, existing store is reused).
- **Dependencies:** A1, B1.

### D2. Materials Ingestion Worker (ARQ job)
- **Spec ref:** §5.1
- **Description:** Background job triggered on the existing material-upload event. Fetches bytes from `Material.file_url`, checks `visibility` is `"ai_only"` or `"both"`, uploads via Gemini Files API, imports into the offering's File Search store, writes/updates `MaterialIndexStatus`.
- **Acceptance criteria:** A test material with `visibility="private"` (or equivalent excluded value) is never indexed. A successful run leaves `MaterialIndexStatus.status="indexed"` with `gemini_document_name` populated. A failed fetch/upload leaves `status="failed"` with `error` populated, and does not crash the worker queue.
- **Dependencies:** A1, B1, B3, D1.

### D3. Reindexing on material update
- **Spec ref:** §5.1 (point 5 — immutability + `stale_needs_reindex`)
- **Description:** On the existing material-update event, mark the corresponding `MaterialIndexStatus.status="stale_needs_reindex"` and requeue via D2's worker (delete-then-reindex, since documents are immutable once indexed).
- **Acceptance criteria:** Updating a previously-indexed material results in the old Gemini document being deleted and a new one indexed; `MaterialIndexStatus` reflects the new `gemini_document_name` and `last_indexed_at`.
- **Dependencies:** D2.

### D4. Format compatibility smoke tests
- **Spec ref:** §5.2, §9 (Phase 1 exit criteria)
- **Description:** Manually verify (not just unit-test) one real file of each format against a live File Search store: PDF, TXT/MD (expected safe), one real DOCX, one real PPTX, one real XLSX, and one scanned/image-only PDF. Confirm OCR actually occurs for the scanned case.
- **Tasks:** Produce a short written result per format (works / partial / broken) and file follow-up tickets for anything that doesn't work as documented.
- **Acceptance criteria:** A results table exists (can live in this ticket or a linked doc) confirming pass/fail per format. **This ticket blocks pilot launch (§9 Phase 1) if DOCX/PPTX/XLSX or OCR fail.**
- **Dependencies:** D1, D2.

### D5. `get_course_outline` function tool
- **Spec ref:** §5.4
- **Description:** Implement the tool function backed by `courses.description`, registered as a Gemini function-calling tool alongside File Search on every chat-turn request (confirmed compatible per spec — the only real incompatibility is File Search + Google Search-grounding, which isn't used here).
- **Acceptance criteria:** Returns `None` (not empty string) when no description/outline exists. Verified callable in the same request as File Search without error.
- **Dependencies:** B1.

### D6. Verify File Search store limit in AI Studio
- **Spec ref:** §5.3 (Implementation note)
- **Description:** Before onboarding more than a couple of course offerings, confirm the real per-project store limit for the active Gemini project (the spec explicitly flags secondary sources as possibly describing pagination defaults, not a real cap).
- **Acceptance criteria:** A confirmed number (or confirmation of "no hard limit found") is documented. If a tight limit exists, file a follow-up ticket to switch to the shared-store + metadata-filter fallback described in §5.3 before it becomes a blocker.
- **Dependencies:** D1.

---

## Epic E — Pedagogy & Prompt Assembly

### E1. System prompt template builder
- **Spec ref:** §2
- **Description:** Function that renders the v1 system prompt template with `course_title`/`course_code` interpolated per offering. Reads `CourseFileSearchStore.system_prompt_override` but for v1 this is expected to always be null — builder should still check it and use it if present (future-proofing per spec) rather than ignore the column entirely.
- **Acceptance criteria:** Given a course offering, output matches the template in §2 with the right identifiers substituted; if `system_prompt_override` is set, it's used instead without a code change elsewhere.
- **Dependencies:** A1.

---

## Epic F — API Surface

### F1. Session CRUD endpoints
- **Spec ref:** §3, §8
- **Description:** Create/list/get/delete endpoints for `ChatSession`, scoped to `current_student` via `AuthorizedStudent`. List should support filtering by `offering_id` and distinguishing top-level sessions from forks (`parent_session_id IS NULL` vs not).
- **Acceptance criteria:** A student cannot see or act on another student's sessions (verified with a negative test). Endpoints return `parent_session_id`, `fork_reason`, `title` so the frontend can render fork lineage.
- **Dependencies:** A1, F3 (authorization check must exist first — see below; can stub initially and wire F3 after).

### F2. Chat turn endpoint with SSE streaming
- **Spec ref:** §3 (Streaming)
- **Description:** `POST` endpoint that accepts a student message for a session, invokes the C3 turn pipeline, and streams the tutor's response back over SSE.
- **Acceptance criteria:** Client receives incremental tokens, not a single blocking response. Stream ends with a final event containing full message metadata (including any fork suggestion from C4).
- **Dependencies:** C3, C4, F3.

### F3. Authorization check — approved `CourseRegistration`
- **Spec ref:** §8 (Authorization)
- **Description:** Before session creation or any File Search query, verify the student has an `approved` `CourseRegistration` for the target `offering_id`. Lives in the Tutor Service layer, not the router, so every call path (including any future non-HTTP entry point) enforces it.
- **Acceptance criteria:** A student with a `pending` or `rejected` registration status is denied session creation with a clear error; a student with no registration row at all is denied identically (not a 500).
- **Dependencies:** A1.

### F4. Fork endpoint
- **Spec ref:** §4.1
- **Description:** `POST` endpoint that takes a `session_id` + the accepted fork suggestion (or references the `ChatMessage.metadata_json` fork payload from C4) and invokes C5 to create the child session.
- **Acceptance criteria:** Returns the new child session's ID and its primer-seeded first assistant message (or is ready to receive the student's first message in the fork — confirm which UX flow the frontend expects before finalizing this response shape).
- **Dependencies:** C5, F3.

---

## Epic G — Observability, Testing & Rollout

### G1. Quota/usage monitoring view
- **Spec ref:** §6 (Usage logging), §9 (Phase 2 bill projection)
- **Description:** A query or lightweight internal endpoint/dashboard over `GeminiUsageLog` to observe call volume, rate-limit hit rate, and token usage — needed both for tuning the limiter now and projecting paid-tier cost later.
- **Acceptance criteria:** Can answer, for a given time window: total calls by `call_type`, % rate-limited, total prompt/candidate tokens.
- **Dependencies:** B3.

### G2. Rate limiter load test
- **Spec ref:** §6
- **Description:** Simulate multiple concurrent students hitting the shared free-tier pool; confirm fair queuing, circuit breaker behavior, and that `MAX_QUEUE_WAIT_SECONDS` produces a clean user-facing degradation message rather than a raw error.
- **Acceptance criteria:** Documented load test results; no unhandled exceptions under simulated 429 storms.
- **Dependencies:** B2, F2.

### G3. End-to-end pilot readiness check
- **Spec ref:** §9 (Phase 1)
- **Description:** Run a full manual pass with 1–2 real course offerings: real materials ingested (D2/D4 passed), real outline lookup (D5), a full multi-turn conversation exercising all three `TurnContext` branches (C1), at least one fork (C5), and confirmed transcript integrity in Postgres (C3).
- **Acceptance criteria:** Checklist of the above items all pass against a real (not mocked) Gemini free-tier project.
- **Dependencies:** All of Epics A–F.

### G4. Phase 2 paid-tier flip checklist
- **Spec ref:** §9 (Phase 2)
- **Description:** Prepare (don't yet execute) the config changes for the paid-tier transition: `GEMINI_TIER=paid`, relaxed `MAX_QUEUE_WAIT_SECONDS`/`CIRCUIT_BREAKER_THRESHOLD`, revisited `RETENTION_SAFETY_MARGIN_HOURS` (55-day retention on paid tier), and a decision on activating `system_prompt_override` per lecturer requests.
- **Acceptance criteria:** A short runbook exists so the actual flip is a config change + redeploy, not a design discussion.
- **Dependencies:** G3 (don't write the runbook until pilot learnings are in).

---

## Dependency Overview (high level)

```
0.1 → 0.2 (human sign-off) → 0.3
                 ↓
        A1, A2  →  B1, B2  →  B3
                 ↓
        C1 → C2 → C3 → C4 → C5
                 ↓
   D1 → D2 → D3, D4, D5, D6   (parallel to C, after B)
                 ↓
        E1 (parallel, low-dependency)
                 ↓
   F3 → F1, F2 → F4
                 ↓
        G1, G2 → G3 → G4
```

**Notes for whoever's sequencing the board:**
- Epic 0 is a hard gate on everything else. Nothing in A–G should start until 0.3 is done — in particular, don't let A1's migration get written or reviewed before the legacy tables are confirmed either dropped or explicitly kept.
- 0.1 is safe to run immediately and requires no other work to be done first.
- 0.2 is a human checkpoint, not agent work — build in the pause.
- Epics C and D can be staffed in parallel once B is done — they don't block each other, only F does.
- D4 (format smoke test) is a hard gate on pilot launch per the spec's own Phase 1 exit criteria — don't let it slip to the end.
- D6 (store limit check) is cheap and should happen early, since it changes D1's design if the limit is tight.
