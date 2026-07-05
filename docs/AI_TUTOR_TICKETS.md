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

### B1-FIX. Fix authentication in `GeminiClientWrapper` (bug found during D4 verification)
- **Status:** Discovered during Batch D4/D6 verification. Blocks D4 from being re-run until fixed.
- **Spec ref:** §3 (B1's own ticket above), §8 (Gemini API key handling)
- **Description:** `GeminiClientWrapper` currently injects a custom `Authorization: Bearer <API_KEY>` header via `http_options` on outbound calls (including `files.upload`). The Gemini API rejects this with `401 UNAUTHENTICATED` — the File Search/Files API authenticates via the API key passed to `genai.Client(api_key=...)` at client construction, not a manually-set bearer header. Uploaded files and File Search stores are associated with the API key's project through the SDK's own auth handling; a hand-rolled header bypasses and conflicts with that.
- **Tasks:**
  - Remove the manual `Authorization: Bearer` header injection from `http_options`.
  - Confirm the `google-genai` client is constructed once with `api_key=settings.GEMINI_API_KEY` and reused, rather than having auth re-specified per-call.
  - Re-check every call site in `GeminiClientWrapper` (chat turns, streaming, any Files API / File Search calls it makes) for the same pattern — this may not be isolated to one call site.
- **Acceptance criteria:**
  - A real (not mocked) call to `files.upload` against the live Gemini project succeeds without a 401.
  - No call site in `GeminiClientWrapper` sets a custom `Authorization` header.
  - B1's original acceptance criteria (mocked-client request construction tests) still pass unmodified.
- **Dependencies:** B1 (fixes it in place — this is a patch, not new functionality).

### B1-FIX-2. Investigate and fix `tools` parameter validation error in `generate_chat_turn` (bug found during D4 re-run)
- **Status:** Discovered during the D4 re-run. **Priority: higher than a typical deferred bug** — this doesn't just affect ingestion verification, it means `GeminiClientWrapper`'s actual chat-turn path (the one every real conversation will use) currently fails whenever tools are attached, which per spec §2/§5.4 is *every* chat turn (File Search + `get_course_outline` are both attached on every call). The D4 re-run only produced results by routing around this method entirely — the production path itself is unverified and likely broken.
- **Spec ref:** §3, §5.4 (tool attachment on every chat-turn request)
- **Description:** During D4 re-run verification, calling `generate_chat_turn` with tools attached threw a Pydantic validation error (`Value error, Tool: expected object with 'type' field`). The previous execution log attributed this to an SDK defect, but **this attribution is not confirmed and should not be assumed** — current Gemini documentation shows the correct tool shape as a plain dict with an explicit `"type"` key (e.g. `{"type": "file_search", "file_search_store_names": [...]}` or `{"type": "function", ...}` for function tools). The error message's wording ("expected object with 'type' field") is consistent with our own code constructing a tool object that's missing that field — this needs to be diagnosed against our actual code before concluding it's unfixable upstream.
- **Tasks:**
  - Inspect exactly how `GeminiClientWrapper` constructs the `tools` list passed to `interactions.create` for chat turns (both the File Search tool attachment and the `get_course_outline` function tool registration from B1/D5).
  - Compare the constructed shape against current SDK/API documentation's expected tool dict shape.
  - If the bug is in our construction: fix it directly.
  - If, after genuine comparison, the bug appears to be a real SDK-side defect: document the specific mismatch with a minimal reproduction, check for an open issue in the `googleapis/python-genai` GitHub repo, and only then treat it as externally blocked — do not conclude this without doing the comparison first.
  - Do not ship the workaround from the D4 re-run (bypassing `generate_chat_turn` for raw `models.generate_content`) as a permanent fix — it uses a different underlying call than the rest of the architecture assumes (Interactions API `previous_interaction_id` state handling from §4.2 doesn't apply to `models.generate_content` the same way), so this would quietly break the state-resolution logic Epic C was built around.
- **Acceptance criteria:**
  - A real (not mocked) `generate_chat_turn` call with both the File Search tool and `get_course_outline` attached succeeds end-to-end against the live Gemini project, using the actual `interactions.create` / Interactions API path (not a `models.generate_content` substitute).
  - A clear root-cause statement in the log: whether this was our bug or a genuine upstream defect, with evidence either way.
  - If genuinely upstream, note it in this ticket for the record, but confirm no other part of the current codebase relies on the broken workaround.
- **Dependencies:** B1, B1-FIX.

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

### D2-FIX. Fix File Search import call in ingestion worker (bug found during D4 verification)
- **Status:** Discovered during Batch D4/D6 verification. Blocks D4 from being re-run until fixed. Depends on B1-FIX also being resolved first (D4 hit the auth error before this bug was even reachable — this one only surfaces once uploads succeed).
- **Spec ref:** §5.1 (D2's own ticket above)
- **Description:** The ingestion worker currently calls `self.client.aio.file_search_stores.documents.create(...)`, which does not exist on the current `google-genai` SDK (`AttributeError: 'AsyncDocuments' object has no attribute 'create'`). The correct current SDK call is `file_search_stores.import_file(file_search_store_name=..., file_name=...)`, which returns a long-running operation to be polled until `operation.done`. There is also a combined `upload_to_file_search_store(file=..., file_search_store_name=...)` call that performs upload + import in a single step — worth evaluating as a simplification of D2's current two-step upload-then-import flow, but not required; a straight fix to the two-step flow is acceptable.
- **Tasks:**
  - Replace the `documents.create` call with `import_file` (or `upload_to_file_search_store` if the worker is restructured to a single-step flow — implementer's choice, document which was chosen and why).
  - Add polling for the returned operation until `operation.done` before marking `MaterialIndexStatus.status="indexed"`.
  - Confirm the async (`.aio`) variants of whichever method is chosen are used, consistent with the rest of the async codebase.
- **Acceptance criteria:**
  - A real (not mocked) material successfully imports into a live File Search store end-to-end, with `MaterialIndexStatus` correctly reflecting `indexed` only after the operation actually completes (not immediately on call return).
  - D2's original acceptance criteria still pass unmodified.
- **Dependencies:** D2, B1-FIX (must be fixed first or this can't be verified against a live store).

### D4. Format compatibility smoke tests
- **Spec ref:** §5.2, §9 (Phase 1 exit criteria)
- **Status:** COMPLETE (see execution logs `batchD4D6_execution_log.md` and `batchD4_rerun_execution_log.md`). Results: PDF and scanned/OCR PDF both PASS with correct retrieval. DOCX/PPTX/XLSX all FAIL with a `500 INTERNAL` error, confirmed via external forum reports to be a currently-active bug on Google's side (File Search's `upload_to_file_search_store` endpoint), not a bug in this codebase — see D7 below for the accepted resolution path.
- **Description:** Manually verify (not just unit-test) one real file of each format against a live File Search store: PDF, TXT/MD (expected safe), one real DOCX, one real PPTX, one real XLSX, and one scanned/image-only PDF. Confirm OCR actually occurs for the scanned case.
- **Decision:** Office format (DOCX/PPTX/XLSX) support is **accepted as a known limitation for pilot launch**. Pilot proceeds with PDF, TXT/MD, and scanned-image (OCR) support only. Lecturers onboarding pilot courses should be asked to export Office-format materials to PDF in the interim. A proper fix (D7) is deferred, not blocking.
- **Acceptance criteria:** Met — results table exists in both execution logs; the Office-format gap is a documented, accepted limitation rather than an open blocker.
- **Dependencies:** D1, D2, B1-FIX, D2-FIX.

### D7. Office-format text-extraction preprocessing fallback (deferred)
- **Status:** DEFERRED. Not required for pilot launch — accepted limitation per D4. Revisit before general availability, or sooner if a pilot lecturer needs Office-format materials indexed before Google fixes the underlying bug.
- **Spec ref:** New — not in original spec v1.2, added in response to D4's findings. Extends §5.1/§5.2's ingestion pipeline.
- **Description:** Google's File Search `upload_to_file_search_store` currently fails on DOCX/PPTX/XLSX with a server-side `500 INTERNAL` error (confirmed external bug, not ours — see D4). Rather than depending on Google fixing this, extract text ourselves before ingestion: for DOCX/PPTX/XLSX materials specifically, run a local extraction step (e.g. `python-docx`, `python-pptx`, `openpyxl`) to pull plain text/structured content, then feed that extracted text to Gemini as a `.txt`/`.md` upload instead of the original binary file. PDF, TXT/MD, and scanned images are unaffected and continue through the existing D2 path unchanged.
- **Tasks (when picked up):**
  - Add a format-detection branch in the ingestion worker: DOCX/PPTX/XLSX route through local extraction first; everything else routes through the existing D2 path unchanged.
  - Choose extraction libraries per format and handle their own failure modes (corrupt files, password-protected files, unusual structure) without crashing the worker.
  - Decide how extracted content is presented to Gemini — e.g. preserving slide/sheet/heading structure as lightweight markdown rather than a flat text dump, so retrieval quality isn't degraded relative to native ingestion.
  - Re-run a scoped version of D4 against the new path once built.
  - Periodically re-check whether Google has fixed the native path — if so, this preprocessing step could potentially be retired, but isn't required to be.
- **Acceptance criteria:** DOCX/PPTX/XLSX materials index successfully via the local-extraction path and are retrievable via File Search with reasonable content fidelity, verified against the same style of real-file test used in D4.
- **Dependencies:** D2, D2-FIX. Not blocking anything else — can be picked up whenever prioritized.

### D5. `get_course_outline` function tool
- **Spec ref:** §5.4
- **Description:** Implement the tool function backed by `courses.description`, registered as a Gemini function-calling tool alongside File Search on every chat-turn request (confirmed compatible per spec — the only real incompatibility is File Search + Google Search-grounding, which isn't used here).
- **Acceptance criteria:** Returns `None` (not empty string) when no description/outline exists. Verified callable in the same request as File Search without error.
- **Dependencies:** B1.

### D6. Verify File Search store limit in AI Studio
- **Spec ref:** §5.3 (Implementation note)
- **Status:** COMPLETE (see execution log `batchD4D6_execution_log.md`). Finding recorded below — no follow-up ticket needed unless/until it becomes a practical constraint.
- **Description:** Before onboarding more than a couple of course offerings, confirm the real per-project store limit for the active Gemini project (the spec explicitly flags secondary sources as possibly describing pagination defaults, not a real cap).
- **Finding:** There is no hard limit on the *number* of File Search stores. The real constraint is storage capacity — Free tier: 1GB total File Search storage per project; Tier 1 (paid): 10GB. Individual files are capped at 2GB. There is also a 60 `CreateFileSearchStore` requests/minute rate limit on the create endpoint itself (irrelevant to steady-state operation, only matters for bulk/backfill provisioning). This means spec §5.3's one-store-per-`CourseOffering` decision is viable in terms of store *count*, but the free tier's 1GB total cap means the number of offerings with materials indexed simultaneously is the real ceiling worth watching, not store count. Revisit if the pilot approaches that ceiling — the shared-store + metadata-filter fallback in §5.3 remains the documented escape hatch if so.
- **Acceptance criteria:** ~~A confirmed number...~~ Met — see Finding above.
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

## Suggested Execution Batches

Each batch below is sized to be one agent session's worth of work: small enough to review properly, but not so fragmented that tightly-coupled pieces get built and tested in isolation from each other. "Depends on" refers to prior batches, not individual tickets, once a batch is defined.

| Batch | Tickets | Why grouped this way |
|---|---|---|
| **0** | 0.1, 0.2, 0.3 | Already scoped as one pass — minor in total, and splitting inventory/plan/execution across sessions would just re-load context for no benefit. Hard gate before anything below starts. |
| **1** | A1, A2 | Both foundational, both zero-dependency, both small. Models and settings are naturally reviewed together since A1's code references A2's config in a couple of places (e.g. default model string). |
| **2** | B1, B2, B3 | B3 is thin wiring glue that only makes sense once B1 and B2 both exist — testing B1 without B2 wired in means testing against a fake rate limiter, and vice versa. Treated as one epic-sized batch rather than three, since none of the three is independently meaningful. |
| **3** | C1, C2, C3 | The core turn pipeline: resolve context → maintain summary → persist turn. These three functions call each other directly per the spec; splitting them would mean shipping code with stub call sites. This is the largest justified batch — flag if it feels too big once B is done, and it can be split into C1+C2 / C3 instead. |
| **4** | C4, C5 | Forking is a distinct, deferrable capability layered on top of the turn pipeline (batch 3), not required for basic chat to work. Kept separate so forking can slip a batch without blocking anything else. |
| **5** | D1, D2, D3 | The ingestion pipeline: provision store → ingest → reindex-on-update. Same logic as batch 2 — D3's reindex path reuses D2's worker, so building them apart risks duplicated or inconsistent logic. |
| **6** | D5, D6 | D5 (outline tool) and D6 (store limit check in AI Studio) are both small, independent, low-risk — good filler batch, not tightly coupled to each other but neither is worth its own solo session. |
| **7** | D4 | Isolated deliberately. This is manual/QA verification work against real files and a live store, not code-writing — different mode of work from every other batch, and it's a hard gate on pilot launch, so it shouldn't get buried inside a coding batch where it might get rushed. |
| **8** | E1 | Small and low-dependency, but touches prompt content that affects every future conversation — worth its own short, carefully-reviewed batch rather than tacking it onto something else. |
| **9** | F3 | Authorization is a security-relevant gate that everything in F depends on. Isolated so it gets focused review before anything is built on top of it. |
| **10** | F1, F2 | Session CRUD and the chat-turn endpoint are the two things a frontend actually needs to integrate against — natural to review as one API surface, now that F3 exists under them. |
| **11** | F4 | Fork endpoint. Kept separate since it depends on both batch 4 (C5) and batch 9 (F3), and forking is still an optional/deferrable feature per batch 4's rationale. |
| **12** | G1, G2 | Usage monitoring and load-testing the rate limiter are both verification-of-the-system-as-built tasks, naturally reviewed together. |
| **13** | G3 | The full end-to-end pilot check. Deliberately solo — it's the "does the whole thing actually work" gate and deserves undivided attention rather than being the tail end of a coding batch. |
| **14** | G4 | Deliberately last and deliberately solo — this is a forward-looking runbook, not something to draft until batch 13's real pilot learnings exist to inform it. |

**General rule going forward:** a batch should never mix "write new code" with "make a destructive/irreversible change" (migrations that drop data, external resource deletion) unless, like Epic 0, the whole batch is explicitly built around a plan-then-approve-then-execute sequence. And no batch should span more than one epic except where the table above explicitly says so.
