# G1 and G2: Observability and Rate Limiter Load Testing Plan

## Proposed Implementation

### G1: Quota/Usage Monitoring
I will implement G1 as an internal Python CLI script (`backend/scripts/tutor_usage_report.py`) rather than a new FastAPI endpoint. This avoids adding new routers or authentication logic for what is essentially an admin/ops task.

**Functionality:**
- The script will connect to the Postgres database using the existing async engine.
- It will accept an optional time window argument (e.g., `--hours 24`).
- It will query `GeminiUsageLog` to compute:
  - Total calls per `call_type`
  - Percentage of calls that were rate-limited (where `was_rate_limited` is True)
  - Total `prompt_token_count` and `candidate_token_count` per `call_type`
- Output will be a clearly formatted console table, explicitly separating ingestion costs from chat turns (per spec §9).

### G2: Rate Limiter Load Test
I will create a load test script (`backend/scripts/test_tutor_rate_limiter.py`) that uses `httpx.AsyncClient` against the live FastAPI `app` object (bypassing the network layer but exercising the full router and dependency injection stack).

**Methodology:**
1. **Mocking Gemini:** Instead of making real API calls, the test script will monkey-patch `genai.Client.aio.interactions.create` to simulate API behavior.
2. **Fair Queuing Simulation:** I will simulate 10 concurrent requests (exceeding the free-tier `max_queue_depth` of 5). The mock will introduce an artificial delay so that the rate limiter queue fills up. The test will verify that requests are processed and that `QuotaExhausted` is raised appropriately when the queue is full or wait time is exceeded.
3. **Circuit Breaker & 429 Storm:** I will configure the mock to repeatedly raise `429` (Quota Exceeded) errors. The test will verify that the circuit breaker trips (preventing further outbound calls for the cooldown period) and eventually resets.
4. **Graceful Degradation Check:** The test will capture the response from the F2 `/chat` endpoint when `QuotaExhausted` is raised to verify if it yields the documented graceful degradation message or if it fails silently/crashes.

> [!IMPORTANT]
> **Strict Scope Adherence:** If the load test reveals that the pipeline suppresses `QuotaExhausted` and fails to yield a graceful degradation message (or otherwise behaves unexpectedly), I will **not** modify `GeminiRateLimiter`, `GeminiClientWrapper`, or `tutor_pipeline.py` to fix it. I will document the failure in the execution log and halt, leaving it as a separate fix ticket for you.

---

## Verification Plan
1. **G1 Check:** I will run `tutor_usage_report.py` against the local database to confirm it accurately aggregates the `GeminiUsageLog` data generated from previous ticket test runs.
2. **G2 Check:** I will execute `test_tutor_rate_limiter.py` locally and record the results, including queue behavior, circuit breaker state transitions, and the exact response payload returned during `QuotaExhausted` conditions.
3. **Execution Log:** Both results will be detailed in `batchG1G2_execution_log.md`.
