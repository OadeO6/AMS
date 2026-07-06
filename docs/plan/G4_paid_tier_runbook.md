# G4: Phase 2 Paid-Tier Flip Runbook

> **Runbook status:** Pre-execution — no config values have been changed yet.  
> **Last reviewed:** 2026-07-05 (post G3 pilot readiness check + C1-VERIFY)  
> **Code changes required:** None — this is a pure env/config flip.  
> **Who can execute:** Anyone with write access to the production `.env` and
> the ability to restart the FastAPI server.

---

## 0. Background and Architecture Guarantee

The AI Tutor system was designed per the "Model as config" principle in spec §3:
every tier-sensitive behaviour — queue depth, circuit breaker threshold, queue
wait timeout, and retention margin — is driven exclusively by environment
variables read at startup via `Settings` in `config.py`. The `GeminiRateLimiter`
reads `GEMINI_TIER` on `__init__` (at app startup) and resolves its max queue
depth from the `_TIER_QUEUE_DEPTHS` dict (`"free" → 5`, `"paid" → 50`).
`resolve_turn_context` reads `GEMINI_RETENTION_SAFETY_MARGIN_HOURS` on every
call.

**This flip is genuinely config-only.** No Python files need editing. No
migration is needed. No schema changes are required. This was confirmed by
reviewing `gemini_rate_limiter.py`, `tutor_pipeline.py`, and `config.py`
in full during the G4 runbook authoring pass.

> [!IMPORTANT]
> The one latent code gap is that `GeminiRateLimiter` is **not currently
> injected into the F2 chat-turn endpoint** (`tutor.py:212-215`) — the
> wrapper is instantiated locally without a `rate_limiter=` argument, so
> the paid-tier queue depth of 50 will not actually be enforced until that
> wiring is completed. This was documented in the G2 load-test log as a
> separate fix ticket. Changing `GEMINI_TIER=paid` will not break anything
> because the absence of the rate limiter is a silent no-op (the guard is
> `if self.rate_limiter:`). However, the relaxed paid-tier limits will not
> take effect for live traffic either. **Resolve the rate-limiter wiring
> ticket before treating the paid-tier queue depth as a real operational
> guarantee.**

---

## 1. Pre-Flip Checklist

Complete every item before changing any config value.

### 1a. Known Non-Blocking Gaps (from G3 + G4 review)

These are **not blockers** for the paid-tier flip but must be acknowledged
so they are not silently forgotten when executing this runbook later.

- **Office-format ingestion (D4/D7 accepted limitation):** DOCX, PPTX, and
  XLSX files currently return `500 INTERNAL` from the Gemini File Search API
  during upload. The system sets `status = "failed"` correctly rather than
  crashing or silently swallowing the error. This limitation applies equally
  on the paid tier — upgrading does not fix it. Any lecturer who has been
  uploading Office materials needs to be informed before Phase 2 if file
  support is expected to expand.

- **Fresh-provisioning path untested (G3 gap):** The G3 pilot check verified
  that an existing File Search store is live and queryable, but it reused the
  store anchored during the D4 test rather than exercising the full
  new-offering provisioning lifecycle (create offering → ingest first material →
  confirm indexed → query). This path should be explicitly tested with a
  fresh course offering before onboarding real Phase 2 courses.

- **Rate-limiter wiring gap (G2 finding):** As noted in §0 above, the
  `GeminiRateLimiter` is not wired into the F2 endpoint. The paid-tier queue
  depth of 50 is configured but not enforced until the wiring ticket is
  resolved. Confirm that ticket's status before announcing paid-tier
  concurrency guarantees to users.

### 1b. Google Cloud / Billing Checks

- [ ] Confirm the Gemini API project is upgraded to a paid billing account in
  Google AI Studio / Google Cloud Console.
- [ ] Verify that the new billing tier's RPM and TPM quotas are visible in the
  quota dashboard. Note the actual limits — they vary by model and region.
- [ ] If switching to a different Gemini model (see §2 below), confirm the new
  model is enabled and has quota allocated on the paid account.
- [ ] Confirm that data-use terms have been reviewed with legal/compliance —
  the pilot ran under free-tier terms (prompts may be used to improve Google
  products). Paid tier changes these terms.

---

## 2. Config Changes

Apply these values to the production `.env` file, then restart the FastAPI
server. The application reads all settings at startup via `get_settings()`
(cached with `@lru_cache`), so a restart is required for any change to take
effect.

### 2a. Required: Tier Flag

```env
GEMINI_TIER=paid
```

**Effect:** `GeminiRateLimiter.__init__` resolves `_max_queue_depth = 50`
(up from `5` on free). No other code path branches on this value directly —
the tier string is only used in the rate limiter.

---

### 2b. Decision Required: Model Upgrade

```env
# Current (free tier):
GEMINI_MODEL=gemini-2.5-flash

# Candidate (only if upgrading model at the same time):
GEMINI_MODEL=<new-model-id>
```

**This is a separate product decision, not an automatic consequence of the
tier flip.** The free-tier pilot ran on `gemini-2.5-flash`. If you are
simultaneously upgrading the model:

- Confirm the new model ID in AI Studio.
- Test the `interactions.create` Interactions API path with the new model
  before going live — the B1-FIX-2 tool schema fix (`FunctionParam` and
  `FileSearchParam` TypedDicts) is model-agnostic, but newer models may
  have different streaming behaviour.
- Rerun the G3 checklist (or a subset) against staging with the new model
  before flipping production.

**Recommendation:** Treat the model upgrade as a separate deployment step
after the tier flip is confirmed stable, unless there is a specific reason
to couple them.

---

### 2c. Required: Queue Wait Timeout

```env
# Current (free tier):
GEMINI_MAX_QUEUE_WAIT_SECONDS=30

# Recommended (paid tier):
GEMINI_MAX_QUEUE_WAIT_SECONDS=10
```

**Reasoning:** On the free tier, 30s was set deliberately high to absorb
burst queuing caused by the narrow queue depth of 5 — callers had to wait
long because the queue was almost always full. On the paid tier, the queue
depth is 50, so callers are unlikely to queue at all under normal load. A
10s timeout is a tighter user-experience bound appropriate for interactive
chat. It is still generous enough to absorb a brief burst (paid RPM limits
are high enough that a 10s wait almost never implies genuine quota
exhaustion). If real 429 traffic data after launch shows this is too tight,
increase incrementally.

---

### 2d. Required: Circuit Breaker Threshold

```env
# Current (free tier):
GEMINI_CIRCUIT_BREAKER_THRESHOLD=5

# Recommended (paid tier):
GEMINI_CIRCUIT_BREAKER_THRESHOLD=10
```

**Reasoning:** On the free tier, 5 consecutive 429s is a reliable signal that
the project has hit its narrow quota ceiling and the breaker should open
immediately to protect the user experience. On the paid tier, a single brief
burst of 429s is much more likely to be transient (e.g. a sudden spike that
the Retry-After mechanism will clear within a few seconds) than a genuine
quota ceiling. Doubling the threshold to 10 gives the adaptive Retry-After
backoff in `_dispatch_loop` time to self-correct before the breaker trips,
avoiding unnecessary circuit opens that would drop real user requests. Do
not raise this above 15 without real traffic data — the breaker exists for a
reason.

---

### 2e. Required: Retention Margin

```env
# Current (free tier):
GEMINI_RETENTION_SAFETY_MARGIN_HOURS=18

# Recommended (paid tier):
GEMINI_RETENTION_SAFETY_MARGIN_HOURS=960
```

**Reasoning from C1-VERIFY findings:** The 18h value was derived from the
free tier's ~24h retention window, applying roughly a 75% safety margin
(18/24 = 0.75) to account for unpredictable eviction. This ratio is sensible
— it keeps the system clear of the danger zone while maximising use of the
faster `PreviousInteractionContext` path.

Applying the same 75% ratio to the paid tier's 55-day (1,320 hour) window:
`1320 × 0.75 = 990h`. However, 990h is ~41 days, which is longer than most
active semester conversations. The practical effect at that value would be
that `SummaryReplayContext` essentially never fires in the student-facing
flow, which is fine for context correctness but means the rolling-summary
maintenance machinery becomes purely defensive. A more operationally useful
value that still applies the same conservatism is **960h (40 days)** —
this keeps a clear 15-day buffer below the 55-day limit, stays below any
realistic active session length, and preserves the same conceptual safety
margin.

> [!IMPORTANT]
> **Do not remove the `SummaryReplayContext` code path regardless of the
> value chosen.** Per spec §9, the spec explicitly calls for keeping this
> code path active even on the paid tier. It serves as the correct fallback
> for: (a) resumed sessions after long absence, (b) Gemini-side evictions
> that can still occur under unusual conditions, and (c) new fork sessions
> (`parent_session_id != None`, `message_count == 0`) which should use the
> primer from `rolling_summary`. The path costs nothing when it doesn't
> fire.

---

### 2f. Optional: Per-Course System Prompt Override

The `CourseFileSearchStore` model has a `system_prompt_override` column
(spec §2, `nullable=True`, defaults to `None`). The application currently
uses the global default system prompt for all offerings (`system_prompt_override`
is never read by `tutor_pipeline.py` in the current implementation).

**Recommendation:** Do not activate this in the runbook. Whether to enable
per-course prompt tuning depends entirely on whether specific lecturers have
requested it — it is a product decision, not an infrastructure decision. When
a lecturer does request it, the column is already in the schema and only
requires: (a) an admin endpoint to set the value, and (b) a one-line change
in `build_system_prompt()` to prefer the override when present.

---

## 3. Complete Config Summary

For convenience, here are all AI Tutor config lines as they should appear in
`.env` after the paid-tier flip:

```env
# Tier
GEMINI_TIER=paid
GEMINI_MODEL=gemini-2.5-flash   # Change if also upgrading model

# Rate limiter
GEMINI_MAX_QUEUE_WAIT_SECONDS=10
GEMINI_CIRCUIT_BREAKER_THRESHOLD=10
GEMINI_CIRCUIT_BREAKER_COOLDOWN_SECONDS=60   # unchanged — 60s is fine on paid tier

# Context window
GEMINI_RETENTION_SAFETY_MARGIN_HOURS=960
GEMINI_SHORT_SESSION_TURN_THRESHOLD=6        # unchanged
GEMINI_SUMMARY_COMPACT_INTERVAL=10          # unchanged
GEMINI_SUMMARY_STALENESS_TURNS=2            # unchanged
```

---

## 4. Post-Flip Verification

After restarting the server with the new config:

1. Check the application startup logs for:
   ```
   GeminiRateLimiter started (tier=paid, max_queue=50, cb_threshold=10)
   ```
   If this line still shows `tier=free` or `max_queue=5`, the server did not
   pick up the new env — confirm the `.env` file was saved and the correct
   process was restarted.

2. Send a test chat message to a session and confirm a 200 SSE stream is
   returned. This confirms the Interactions API call path is working on the
   paid billing account.

3. If the model was also changed, confirm the response body mentions the
   model or check the `GeminiUsageLog` table for a recent `chat_turn` row —
   the response metadata will include the model used.

4. Run the G3 pilot checklist (or its subset covering the F2 chat-turn path)
   against staging before touching production, if staging exists.

---

## 5. Scope Compliance Confirmation

- **No code files were modified** to produce this runbook.
- **No config values were changed.** The current `.env` still has
  `GEMINI_TIER=free` and all free-tier defaults.
- **No API schema changes.** This ticket introduces no new endpoints or
  schema mutations.
- **Sub-agent delegation:** No test execution was required for this ticket
  (it is documentation only). Standing rule noted; not applicable here.
