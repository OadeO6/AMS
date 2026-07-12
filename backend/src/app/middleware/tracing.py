# src/app/middleware/tracing.py
"""
OpenTelemetry initialization and instrumentation.

Wires OTLP export and instruments FastAPI, SQLAlchemy, HTTPX, and Redis.
"""

from __future__ import annotations

import os
from typing import TYPE_CHECKING

import structlog
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor
from opentelemetry.instrumentation.redis import RedisInstrumentor
from opentelemetry.instrumentation.sqlalchemy import SQLAlchemyInstrumentor
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

from app.config import settings

if TYPE_CHECKING:
    from fastapi import FastAPI

logger = structlog.get_logger()


def setup_tracing(app: FastAPI) -> None:
    """Configure completely automated distributed tracing across the stack."""

    if os.environ.get("OTEL_SDK_DISABLED", "").strip().lower() in ("true", "1"):
        logger.info("OpenTelemetry tracing disabled via OTEL_SDK_DISABLED=true")
        return

    if settings.is_local:
        # In local development, we shouldn't fail or warn loudly if OTLP is missing,
        # but we wire it up just in case someone is running jaeger locally.
        logger.debug("Configuring OpenTelemetry in local mode")

    resource = Resource.create({"service.name": settings.OTEL_SERVICE_NAME})
    provider = TracerProvider(resource=resource)

    # Parse headers like "key=value,key2=value2"
    headers_dict = {}
    if settings.OTEL_EXPORTER_OTLP_HEADERS:
        for item in settings.OTEL_EXPORTER_OTLP_HEADERS.split(","):
            if "=" in item:
                k, v = item.split("=", 1)
                headers_dict[k.strip()] = v.strip()

    # Use OTLP HTTP
    endpoint = settings.OTEL_EXPORTER_OTLP_ENDPOINT
    # Honeycomb usually expects the explicit path for http export if the SDK doesn't auto-append properly
    if endpoint == "https://api.honeycomb.io" or endpoint == "https://api.honeycomb.io/":
        endpoint = "https://api.honeycomb.io/v1/traces"

    otlp_exporter = OTLPSpanExporter(
        endpoint=endpoint,
        headers=headers_dict if headers_dict else None
    )
    provider.add_span_processor(BatchSpanProcessor(otlp_exporter))

    trace.set_tracer_provider(provider)

    # ------------------------------------------------------------------
    # Instrument everything globally
    # ------------------------------------------------------------------

    # 1. FastAPI (ASGI)
    # Ignore health routes to avoid swamping trace storage
    FastAPIInstrumentor.instrument_app(
        app,
        excluded_urls="healthz,readyz,metrics",
    )

    # 2. Redis
    RedisInstrumentor().instrument()

    # 3. HTTPX
    HTTPXClientInstrumentor().instrument()

    # Note: SQLAlchemy is instrumented later in database engine creation,
    # but we can optionally instrument engine broadly here. The safer
    # route is instrumenting the driver globally:
    try:
        from app.core.database import engine

        SQLAlchemyInstrumentor().instrument(
            engine=engine.sync_engine,
        )
    except Exception as e:
        logger.warning(f"Failed to instrument sqlalchemy globally: {e}")
