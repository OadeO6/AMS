# src/app/api/v1/health.py
"""
Health check endpoints — no authentication required.

Liveness  GET /healthz  → 200 {"status": "ok"}
Readiness GET /readyz   → 200 if DB + Redis reachable, 503 otherwise.

Used by Kubernetes / Docker healthchecks and load balancers.
"""

from __future__ import annotations

from fastapi import APIRouter, status, Request
from fastapi.responses import JSONResponse
import time
from sqlalchemy import text, select, func, Integer
from google import genai

from app.core.database import AsyncSessionFactory
from app.config import settings
from app.models.tutor import GeminiUsageLog

router = APIRouter(tags=["health"])


@router.get(
    "/healthz",
    summary="Liveness probe",
    status_code=status.HTTP_200_OK,
)
async def liveness() -> dict[str, str]:
    """Always returns 200. Signals the process is running."""
    return {"status": "ok"}


@router.get(
    "/readyz",
    summary="Readiness probe",
    status_code=status.HTTP_200_OK,
)
async def readiness() -> JSONResponse:
    """Return 200 only when the DB and Redis are reachable.

    The Redis check is performed via the module-level pool imported from
    ``core.redis`` (written in Layer 6). If redis is unreachable it is
    reported in the response but does NOT raise an exception during startup
    — the pod will simply never become Ready.
    """
    failures: dict[str, str] = {}

    # ------------------------------------------------------------------
    # Database check
    # ------------------------------------------------------------------
    try:
        async with AsyncSessionFactory() as session:
            await session.execute(text("SELECT 1"))
    except Exception as exc:
        failures["database"] = str(exc)

    # ------------------------------------------------------------------
    # Redis check (deferred import so Layer 5 compiles before redis.py exists)
    # ------------------------------------------------------------------
    try:
        from app.core.redis import redis_pool

        await redis_pool.ping()
    except Exception as exc:
        failures["redis"] = str(exc)

    if failures:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "degraded", "failures": failures},
        )
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content={"status": "ok"},
    )


@router.get(
    "/healthz/ai",
    summary="AI Health and Stats probe",
    status_code=status.HTTP_200_OK,
)
async def ai_health(request: Request, prompt: str | None = None) -> JSONResponse:
    """Return 200 with AI model details and consumption stats, or 503 if API is down."""
    failures: dict[str, str] = {}
    model_info = None
    stats = {}
    rate_limit_status = {}
    ai_response = None

    # 0. Get rate limiter status
    try:
        rate_limiter = request.app.state.tutor_rate_limiter
        now = time.monotonic()
        rate_limit_status = {
            "queue_size": rate_limiter._queue.qsize(),
            "max_queue_depth": rate_limiter._max_queue_depth,
            "consecutive_failures": rate_limiter._consecutive_failures,
            "circuit_breaker_open": (rate_limiter._open_until is not None and now < rate_limiter._open_until),
            "retry_after_active": (rate_limiter._retry_after_expires > now)
        }
    except Exception as exc:
        failures["rate_limiter"] = str(exc)

    # 1. Test AI Connection and get details
    try:
        client = genai.Client(api_key=settings.GEMINI_API_KEY)
        model_details = await client.aio.models.get(model=settings.GEMINI_MODEL)
        model_info = {
            "name": model_details.name,
            "version": getattr(model_details, "version", "unknown"),
            "display_name": getattr(model_details, "display_name", "unknown"),
            "input_token_limit": getattr(model_details, "input_token_limit", None),
            "output_token_limit": getattr(model_details, "output_token_limit", None),
        }
        
        # Test prompt if provided
        if prompt:
            res = await client.aio.models.generate_content(
                model=settings.GEMINI_MODEL, 
                contents=prompt
            )
            ai_response = res.text
            
    except Exception as exc:
        failures["ai_api"] = str(exc)

    # 2. Get Consumption Data
    try:
        async with AsyncSessionFactory() as session:
            stmt = select(
                func.count(GeminiUsageLog.id).label("total_requests"),
                func.sum(GeminiUsageLog.prompt_token_count).label("total_prompt_tokens"),
                func.sum(GeminiUsageLog.candidate_token_count).label("total_candidate_tokens"),
                func.sum(func.cast(GeminiUsageLog.was_rate_limited, Integer)).label("total_rate_limited"),
            )
            result = await session.execute(stmt)
            row = result.fetchone()
            if row:
                stats = {
                    "total_requests": row.total_requests or 0,
                    "total_prompt_tokens": row.total_prompt_tokens or 0,
                    "total_candidate_tokens": row.total_candidate_tokens or 0,
                    "total_rate_limited": row.total_rate_limited or 0,
                }
    except Exception as exc:
        failures["database"] = str(exc)

    if failures:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "status": "degraded",
                "failures": failures,
                "model": settings.GEMINI_MODEL,
                "rate_limiter": rate_limit_status,
                "stats": stats,
            },
        )

    response_data = {
        "status": "ok",
        "model": settings.GEMINI_MODEL,
        "details": model_info,
        "rate_limiter": rate_limit_status,
        "consumption": stats,
    }
    if ai_response:
        response_data["test_prompt_response"] = ai_response

    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content=response_data,
    )

