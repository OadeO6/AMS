# src/app/services/gemini_rate_limiter.py
"""
GeminiRateLimiter — the single quota chokepoint for every outbound Gemini call.

Design decisions:
- Uses asyncio.PriorityQueue + asyncio.Semaphore for fair, bounded queuing.
- Priority 0 = interactive chat; 1 = background (ingestion, summary compaction).
- FIFO within the same priority via a monotonic sequence number.
- Circuit breaker trips after CIRCUIT_BREAKER_THRESHOLD consecutive 429/5xx,
  blocks all calls for CIRCUIT_BREAKER_COOLDOWN_SECONDS, then auto-resets.
- Tier-aware max queue depth: "free" → 5, "paid" → 50.
- Adapts pacing from real Retry-After headers — no hardcoded RPM ceiling.
"""

import asyncio
import logging
import time
from itertools import count
from contextlib import asynccontextmanager
from typing import AsyncGenerator

from app.config import settings
from app.services.gemini_wrapper import GeminiRateLimiterInterface

logger = logging.getLogger(__name__)

# Max queue depth per tier — "free" is aggressive to protect shared project quota
_TIER_QUEUE_DEPTHS: dict[str, int] = {
    "free": 5,
    "paid": 50,
}


class QuotaExhausted(Exception):
    """Raised when a caller cannot get a slot within MAX_QUEUE_WAIT_SECONDS,
    or when the circuit breaker is open."""

    def __init__(self, message: str = "Gemini quota exhausted", circuit_open: bool = False):
        super().__init__(message)
        self.circuit_open = circuit_open


class GeminiRateLimiter(GeminiRateLimiterInterface):
    """
    Single chokepoint for all outbound Gemini calls. Config-driven, tier-aware.
    Adapts based on real 429s rather than assuming a fixed rate ceiling.

    Instantiate once at application startup and inject into GeminiClientWrapper.
    """

    def __init__(self) -> None:
        tier = settings.GEMINI_TIER
        self._max_queue_depth: int = _TIER_QUEUE_DEPTHS.get(tier, _TIER_QUEUE_DEPTHS["free"])
        self._max_wait: int = settings.GEMINI_MAX_QUEUE_WAIT_SECONDS
        self._cb_threshold: int = settings.GEMINI_CIRCUIT_BREAKER_THRESHOLD
        self._cb_cooldown: int = settings.GEMINI_CIRCUIT_BREAKER_COOLDOWN_SECONDS

        # Fair-queuing state
        # Queue entries: (priority, sequence, asyncio.Future)
        self._queue: asyncio.PriorityQueue[tuple[int, int, asyncio.Future[None]]] = (
            asyncio.PriorityQueue()
        )
        self._seq = count()  # Monotonically increasing — FIFO within same priority band
        self._semaphore = asyncio.Semaphore(1)  # One concurrent call at a time (adaptive later)
        self._dispatcher_task: asyncio.Task | None = None  # noqa: UP007 — may be unset until start()

        # Circuit breaker state
        self._consecutive_failures: int = 0
        self._open_until: float | None = None  # monotonic deadline

        # Adaptive backoff — extra delay injected between calls after a 429
        self._extra_delay_seconds: float = 0.0
        self._retry_after_expires: float = 0.0  # monotonic time when Retry-After lifts

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    def start(self) -> None:
        """Start the background dispatcher. Call once at app startup."""
        if self._dispatcher_task is None or self._dispatcher_task.done():
            self._dispatcher_task = asyncio.ensure_future(self._dispatch_loop())
            logger.info(
                "GeminiRateLimiter started (tier=%s, max_queue=%d, cb_threshold=%d)",
                settings.GEMINI_TIER,
                self._max_queue_depth,
                self._cb_threshold,
            )

    def stop(self) -> None:
        """Cancel the dispatcher. Call at app shutdown."""
        if self._dispatcher_task and not self._dispatcher_task.done():
            self._dispatcher_task.cancel()

    # ------------------------------------------------------------------
    # Public API — used by GeminiClientWrapper
    # ------------------------------------------------------------------

    @asynccontextmanager
    async def acquire(self, priority: int = 0, req_idx: str | int | None = None) -> AsyncGenerator[None, None]:
        """
        Block until a quota slot is available, then yield. The semaphore is released
        when the context block exits.

        Raises QuotaExhausted if:
        - The circuit breaker is open, OR
        - The queue is already at max depth (immediate rejection), OR
        - MAX_QUEUE_WAIT_SECONDS elapses without getting a slot.
        """
        # 1. Circuit breaker check
        now = time.monotonic()
        if self._open_until is not None:
            if now < self._open_until:
                remaining = round(self._open_until - now, 1)
                caller_id = req_idx if req_idx is not None else "None"
                print(f"      [SEMAPHORE] Req {caller_id} (seq=N/A) REJECTED at {time.time():.3f} (Circuit Breaker)")
                raise QuotaExhausted(
                    f"Circuit breaker open — retry in {remaining}s", circuit_open=True
                )
            else:
                # Cooldown elapsed — reset
                self._open_until = None
                self._consecutive_failures = 0
                logger.info("GeminiRateLimiter: circuit breaker closed after cooldown")

        # 2. Queue depth check (early rejection — don't let the queue grow unbounded)
        if self._queue.qsize() >= self._max_queue_depth:
            caller_id = req_idx if req_idx is not None else "None"
            print(f"      [SEMAPHORE] Req {caller_id} (seq=N/A) REJECTED at {time.time():.3f} (Queue Full)")
            raise QuotaExhausted(
                f"Gemini request queue full ({self._max_queue_depth} waiters)", circuit_open=False
            )

        # 3. Ensure dispatcher is running (lazy start if not explicitly called)
        if self._dispatcher_task is None or self._dispatcher_task.done():
            self.start()

        # 4. Enqueue a waiter future
        loop = asyncio.get_event_loop()
        future: asyncio.Future[None] = loop.create_future()
        seq = next(self._seq)
        caller_id = req_idx if req_idx is not None else "None"
        await self._queue.put((priority, seq, future))

        # 5. Wait for the dispatcher to resolve our future, with timeout
        try:
            await asyncio.wait_for(asyncio.shield(future), timeout=self._max_wait)
        except TimeoutError:
            # Cancel our pending future to free the queue slot
            future.cancel()
            print(f"      [SEMAPHORE] Req {caller_id} (seq={seq}) REJECTED at {time.time():.3f} (Timeout)")
            raise QuotaExhausted(
                f"Timed out waiting for Gemini slot after {self._max_wait}s", circuit_open=False
            )

        # The dispatcher acquired the semaphore for us.
        print(f"      [SEMAPHORE] Req {caller_id} (seq={seq}) ACQUIRED lock at {time.time():.3f}")

        try:
            yield
        finally:
            print(f"      [SEMAPHORE] Req {caller_id} (seq={seq}) RELEASED lock at {time.time():.3f}")
            self._semaphore.release()

    def report_result(self, status_code: int, response_headers: dict[str, str]) -> None:
        """
        Feed real response data back to adapt pacing.

        - Tracks consecutive failures for circuit breaker logic.
        - Respects Retry-After header from 429 responses.
        - Resets failure count on success.
        """
        if status_code == 429 or status_code >= 500:
            self._consecutive_failures += 1
            logger.warning(
                "GeminiRateLimiter: failure recorded (status=%d, consecutive=%d)",
                status_code,
                self._consecutive_failures,
            )

            # Respect Retry-After if present (value is seconds)
            retry_after_raw = response_headers.get("retry-after") or response_headers.get(
                "Retry-After"
            )
            if retry_after_raw:
                try:
                    retry_after_secs = float(retry_after_raw)
                    self._retry_after_expires = time.monotonic() + retry_after_secs
                    logger.info(
                        "GeminiRateLimiter: Retry-After header = %ss", retry_after_secs
                    )
                except ValueError:
                    pass

            # Trip circuit breaker if threshold crossed
            if self._consecutive_failures >= self._cb_threshold:
                self._open_until = time.monotonic() + self._cb_cooldown
                logger.error(
                    "GeminiRateLimiter: circuit breaker OPEN for %ds after %d consecutive failures",
                    self._cb_cooldown,
                    self._consecutive_failures,
                )
        else:
            # Successful call — reset counters
            if self._consecutive_failures > 0:
                logger.info(
                    "GeminiRateLimiter: consecutive failure count reset (was %d)",
                    self._consecutive_failures,
                )
            self._consecutive_failures = 0
            self._extra_delay_seconds = 0.0

    # ------------------------------------------------------------------
    # Internal dispatcher
    # ------------------------------------------------------------------

    async def _dispatch_loop(self) -> None:
        """
        Background coroutine. Pops waiters from the queue one at a time,
        resolving each future when a semaphore slot is available.

        Tier-aware extra delay (from Retry-After headers) is enforced here.
        """
        logger.debug("GeminiRateLimiter dispatcher started")
        while True:
            try:
                _priority, _seq, future = await self._queue.get()
            except asyncio.CancelledError:
                break

            # If this waiter was cancelled (timed out), skip it
            if future.cancelled():
                self._queue.task_done()
                continue

            # Enforce Retry-After delay before releasing the next slot
            now = time.monotonic()
            if self._retry_after_expires > now:
                wait = self._retry_after_expires - now
                logger.debug("GeminiRateLimiter: honouring Retry-After, sleeping %.1fs", wait)
                await asyncio.sleep(wait)

            # Acquire semaphore on behalf of the caller
            await self._semaphore.acquire()
            if not future.cancelled():
                # Wake up the caller. The caller is now responsible for releasing the semaphore.
                future.set_result(None)
            else:
                # If caller cancelled/timed out, release the semaphore for the next one
                self._semaphore.release()

            self._queue.task_done()

        logger.debug("GeminiRateLimiter dispatcher stopped")
