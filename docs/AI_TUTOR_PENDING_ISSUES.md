# AI Tutor — Pending Issues (Non-Blocking)

Minor findings discovered during implementation that are **not worth blocking pilot launch or the current ticket sequence for**, but shouldn't be forgotten. Revisit once the system is stable and running. This file is not a substitute for the main ticket file — anything here that later turns out to matter enough to fix gets promoted to a real ticket in `ai_tutor_implementation_tickets.md` at that point.

---

## 1. Silent exception-swallowing pattern (recurring — 3rd instance found)

**First noted:** During D3-FIX investigation (D2-VERIFY-LIVE batch).

**Pattern:** Multiple times now, a real bug has been hidden because something in the call stack catches an exception and lets the request return a misleadingly successful response, instead of surfacing the error:

1. `GeminiClientWrapper`'s original optional `rate_limiter` argument silently no-op'd instead of failing when missing (fixed in B3-FIX by making it required).
2. The ingestion `TypeError`/`AttributeError` stack in `ingest_material_task` — not itself a silent swallow (ARQ's retry mechanism correctly marked the job failed), but it took real investigation to confirm that, because the *test scripts* that had been used to validate ingestion never went through the real task path at all, creating the same practical effect of hiding a dead code path.
3. `LecturerService.update_material`'s `AttributeError` (fixed in D3-FIX) — the PATCH endpoint returned `200 OK` despite the reindex logic crashing internally. This one is a confirmed, genuine silent swallow somewhere between the service and the endpoint response.

**Why it's not a ticket yet:** Fixing pattern #3's specific instance (D3-FIX) doesn't require finding or fixing whatever broader exception-handling convention caused it. A full audit of exception handling across the API would be a meaningfully larger effort than any single ticket so far, and there's no evidence yet that it's an urgent risk beyond the three specific instances already caught.

**Revisit when:** The system is stable post-pilot-launch. Worth a dedicated audit ticket at that point: search for broad `try/except` blocks (especially ones catching `Exception` generically) across the API layer, and check whether they're masking real failures behind `200`-range responses elsewhere in the codebase, not just the three spots found so far.

---

*(Add further entries below this line, one `##` section per issue, as they come up.)*
