import asyncio
import time
import pytest
from unittest.mock import patch

from app.services.gemini_rate_limiter import GeminiRateLimiter, QuotaExhausted
from app.config import settings

@pytest.fixture
def limiter():
    rl = GeminiRateLimiter()
    rl.start()
    yield rl
    rl.stop()

@pytest.mark.asyncio
async def test_fair_queuing():
    # Do NOT use the fixture to avoid pre-starting the dispatcher
    rl = GeminiRateLimiter()
    order = []
    
    async def worker(id, priority):
        await rl.acquire(priority=priority)
        order.append(id)

    # Queue them up
    tasks = [
        asyncio.create_task(worker("p1_a", 1)),
        asyncio.create_task(worker("p0_a", 0)),
        asyncio.create_task(worker("p1_b", 1)),
        asyncio.create_task(worker("p0_b", 0)),
        asyncio.create_task(worker("p0_c", 0)),
    ]
    # Let them enter the queue
    await asyncio.sleep(0.1)
    
    # Wait for all
    await asyncio.gather(*tasks)
    
    # Expected order: all priority 0 first (in order of arrival), then priority 1
    assert order == ["p0_a", "p0_b", "p0_c", "p1_a", "p1_b"]
    
    rl.stop()

@pytest.mark.asyncio
async def test_circuit_breaker():
    limiter = GeminiRateLimiter()
    # Report consecutive failures
    for _ in range(settings.GEMINI_CIRCUIT_BREAKER_THRESHOLD):
        limiter.report_result(429, {})
        
    # Circuit breaker should be open
    with pytest.raises(QuotaExhausted) as excinfo:
        await limiter.acquire()
    assert excinfo.value.circuit_open is True
    
    # Manually bypass cooldown
    limiter._open_until = time.monotonic() - 1
    
    # Should acquire successfully now
    await asyncio.wait_for(limiter.acquire(), timeout=1.0)
        
    # Reset failure count
    limiter.report_result(200, {})
    await asyncio.wait_for(limiter.acquire(), timeout=1.0)
    
    limiter.stop()

@pytest.mark.asyncio
async def test_tier_queue_depth(monkeypatch):
    # Test free tier
    monkeypatch.setattr(settings, "GEMINI_TIER", "free")
    rl_free = GeminiRateLimiter()
    
    # Fill up the free tier queue (max 5)
    for i in range(5):
        await rl_free._queue.put((0, i, asyncio.Future()))
        
    # The next one should raise immediately
    with pytest.raises(QuotaExhausted, match="queue full"):
        await rl_free.acquire()
    
    # Paid tier has 50 depth
    monkeypatch.setattr(settings, "GEMINI_TIER", "paid")
    rl_paid = GeminiRateLimiter()
    
    # Queue 10, should not fail
    for i in range(10):
        await rl_paid._queue.put((0, i, asyncio.Future()))
        
    assert rl_paid._queue.qsize() == 10
    
    # Test internal limits are set correctly
    assert rl_free._max_queue_depth == 5
    assert rl_paid._max_queue_depth == 50
