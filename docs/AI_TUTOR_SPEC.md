# AI Tutor Module — Technical Specification

**Status:** v1.2 — Stable. All open items resolved. Ready for implementation.
**Audience:** The engineering team implementing and integrating the AI Tutor into the existing AMS platform.

---

## 1. Overview & Goals

This module adds an AI tutor to the existing AMS platform, which already handles teacher/student/class/course management and JWT-based authentication. It is **not** a standalone product — it mounts inside the existing FastAPI app (same process, same database) as a new set of routers and services.

**Core capabilities:**

- One tutor "persona" per course offering, grounded in that offering's lecturer-provided materials and (if defined) its official outline.
- Multiple isolated chat sessions per student — like separate conversations — plus the ability to **fork** a session mid-conversation to explore a side topic without derailing the original thread.
- Powered by Gemini 2.5 Flash via the Interactions API (`google-genai` SDK, already in `pyproject.toml`). The platform's Postgres database is the durable source of truth for every conversation. Gemini-side interaction IDs are a performance optimization, never the only copy.
- Designed to run correctly on the Gemini free tier now, with a clean config-only transition to paid tier later.

**Non-goals (out of scope):**

- Grading, gradebooks, or assessment scoring.
- Authentication/identity — this module consumes the existing `AuthorizedStudent` dependency; it does not re-implement auth.
- Managing courses, materials, or classes — reads that data, doesn't own it.
- The lecturer-facing material upload flow — already exists.

---

## 2. Pedagogy & System Prompt Design

**Tutoring stance:** An experienced university-level tutor. Default toward guiding the student toward the answer, but answer directly when that is more useful (factual recall, a student who is genuinely stuck after multiple guided attempts, requests for definitions). This is expressed as guidance in the system prompt — a spectrum with judgment left to the model — not a hard mode switch.

**Target audience:** University undergraduates. The system prompt should assume this level of education — no need for simplified language, but also no assumption of graduate-level background. This is fixed for v1.

**Per-course tutoring-stance overrides:** Not required for v1. The `tutor_chat_sessions` table includes a `system_prompt_override` field on `CourseFileSearchStore` (see §7) to make retrofitting this trivial later — but the system prompt template does not expose it in v1.

**Per-turn context available to the tutor:**

- The course offering's File Search store (lecturer materials) as a retrieval tool — see §5.
- The `get_course_outline` function tool — see §5.
- A standing system instruction covering: course identity, tutoring stance, university-undergrad target audience, and an instruction to ground factual/course-specific claims in the course materials via File Search, explicitly stating when something is not covered.

**System prompt template (v1):**

```
You are an AI tutor for the course "{course_title}" ({course_code}).
Your audience is university undergraduates. Your role is to guide students toward
understanding rather than simply providing answers — but be direct when a student
is genuinely stuck, asks for a definition, or needs a factual clarification.

Ground all course-specific and factual claims in the course materials available
to you via File Search. When a topic is not covered by the materials, say so
plainly rather than drawing on general knowledge alone.

Course outline: use the get_course_outline tool to retrieve it if relevant.
```

---

## 3. Architecture

```mermaid
flowchart TD
    S[Student, via existing frontend] -->|Bearer JWT| EB[Existing FastAPI App<br/>auth + course/student data]
    EB --> TS[Tutor Service<br/>this module]
    TS --> RL[Rate Limiter / Quota Gate]
    RL --> GW[Gemini Client Wrapper]
    GW -->|Interactions API, stream=True| GEM[Gemini 2.5 Flash]
    GEM -.tool call.-> FS[File Search<br/>per-offering store]
    GEM -.tool call.-> CO[get_course_outline tool]
    CO --> EB
    GW --> TS
    TS -->|persist every turn| DB[(Postgres<br/>source of truth)]
    TS -->|SSE stream| S
```

**Components:**

| Component | Responsibility |
|---|---|
| Tutor Service | Session/fork lifecycle, request orchestration; the only component that calls the Gemini Client Wrapper |
| Gemini Client Wrapper | Encapsulates `google-genai` Interactions API; implements state-resolution (§4); nothing else calls Gemini directly |
| Rate Limiter / Quota Gate | Single chokepoint for every outbound Gemini call (§6) |
| Materials Ingestion Worker | Fetches material bytes from MinIO/S3 `file_url`, indexes into the offering's File Search store (§5) |
| Course Outline Tool Handler | Backs `get_course_outline` by querying `courses` + `course_offerings` tables |
| Persistence Layer | SQLAlchemy async — owns the `tutor_*` tables in §7; reads existing tables read-only |

**Deployment:** Mounted inside the existing FastAPI app — same process, same `AsyncSession`, same `settings` singleton. The tutor router is added to `api_router` in `src/app/api/router.py`.

**Model as config:** The Gemini model ID lives in `settings.GEMINI_MODEL` (new env var, default `"gemini-2.5-flash"`). Only `GeminiClientWrapper` reads this value. No other file references the model string.

**Streaming:** Responses stream token-by-token via Server-Sent Events (SSE). The Interactions API's `stream=True` is used. The existing `google-genai>=2.10.0` dependency supports this natively.

---

## 4. Session & State Model

A **session** is a single isolated chat, scoped to exactly one course offering and one student. A student can have multiple open sessions simultaneously.

### 4.1 Forking

- The model signals a fork suggestion by returning a structured field in its response (via function-calling/structured output), not free text — the field contains `topic` and `reason`.
- When the student accepts, the backend creates a **new child session** with `parent_session_id` set, seeded with a short **primer** (not the full parent transcript) built by `build_fork_primer()`.
- The parent session is untouched.
- Forks can be recursively forked — `parent_session_id` is self-referential; no special-casing needed.

### 4.2 State delivery per turn

**Hard requirement:** Postgres holds the complete authoritative transcript of every session, written on every turn, regardless of which context mechanism was used. Gemini-side `previous_interaction_id` is a performance optimization only — it can expire without warning on the free tier.

Three context delivery strategies, chosen per-turn by `resolve_turn_context()`:

| Strategy | When used |
|---|---|
| `previous_interaction_id` (default) | Prior interaction is within the safe retention window (`RETENTION_SAFETY_MARGIN` config; keep well under free tier's ~1 day window) |
| Summary replay (fallback) | Prior interaction is stale, or Gemini returns not-found. Rebuilds from `rolling_summary` and starts a fresh interaction chain |
| Full-history replay (edge case) | Session is short (`message_count <= SHORT_SESSION_TURN_THRESHOLD`) and replaying is cheap; or manual fallback |

```python
def resolve_turn_context(session: "ChatSession", db: "AsyncSession") -> "TurnContext":
    """
    Decide how to supply conversational context to Gemini for the next turn.
    Returns one of: PreviousInteractionContext | SummaryReplayContext | FullHistoryContext.

    Decision order:
      1. If session.last_interaction_at is within RETENTION_SAFETY_MARGIN of Gemini's
         free-tier retention window -> PreviousInteractionContext(last_gemini_interaction_id).
      2. Else if session.message_count <= SHORT_SESSION_TURN_THRESHOLD (config, default 6)
         -> FullHistoryContext(all ChatMessage rows for this session).
      3. Else -> SummaryReplayContext(session.rolling_summary).

    The Q&A is persisted to ChatMessage after every turn regardless of which path is taken.
    """
    ...


def maintain_rolling_summary(
    session: "ChatSession",
    new_turn: "ChatMessage",
    db: "AsyncSession",
) -> None:
    """
    Called after every turn is persisted. Keeps session.rolling_summary current so that
    SummaryReplayContext is always ready. Strategy: append new turn content inline for
    the first N turns, then call Gemini to re-summarize the whole thing periodically
    (every SUMMARY_COMPACT_INTERVAL turns, config default 10).

    rolling_summary must never be more than SUMMARY_STALENESS_TURNS (config, default 2)
    turns behind.
    """
    ...


def build_fork_primer(
    parent_session: "ChatSession",
    origin_message: "ChatMessage",
    db: "AsyncSession",
) -> str:
    """
    Builds the seed context for a newly forked session. Short by design.
    Sources: parent_session.rolling_summary + origin_message content +
    the model's stated fork reason.
    """
    ...
```

---

## 5. Course Materials & File Search

### 5.1 Ingestion pipeline

1. Materials are stored in MinIO/S3 — the `Material.file_url` column holds the stable URL.
2. Only materials with `visibility` of `"ai_only"` or `"both"` are eligible for indexing (enforced by the ingestion worker).
3. The Materials Ingestion Worker fetches the bytes, uploads via Gemini's Files API, then imports into the offering's File Search store.
4. File Search storage is persistent once indexed. Raw Files API uploads expire after 48 hours and are not used as a durable store.
5. **Documents are immutable once indexed.** Updates require delete-then-reindex. The existing `Material` model has `indexed` and `indexed_at` fields — the `MaterialIndexStatus` table in §7 extends this with richer status tracking. When a material is replaced, the worker sets `status = "stale_needs_reindex"` and requeues.
6. Ingestion runs as an ARQ background worker (ARQ is already in `pyproject.toml`), triggered on the existing material-upload event.

### 5.2 Format handling

| Format | Handling |
|---|---|
| PDF, TXT, MD | Natively supported — no pre-processing |
| DOCX, PPTX, XLSX | Supported per docs; **smoke-test one real file of each type before relying on it** during implementation |
| Scanned images (image-only PDFs, photos of notes) | Natively supported — File Search's pipeline handles OCR internally |

### 5.3 Store topology

**Decision: one File Search store per `CourseOffering`** (not per `Course`). Rationale:

- Course offerings are the unit of student enrollment (`CourseRegistration.offering_id`) and material ownership (`Material.offering_id`) — scoping stores to offerings is consistent and clean.
- A `CourseOffering` maps to one semester of one course, so stores are naturally bounded in size.
- The metadata-filter approach is a documented fallback if project-level store limits turn out to be a constraint — the `CourseFileSearchStore` table stores the `gemini_store_name` and can be repurposed for a shared-store model without schema changes.

> **Implementation note:** Verify the actual per-project File Search store limit in AI Studio for the active project before creating more than a few stores. If the limit is tight, switch to a single shared store filtered by `course_offering_id` metadata — the data model supports both approaches.

### 5.4 Course outline tool

`get_course_outline` is a function-calling tool backed by the `courses` table (`courses.description` serves as the outline/syllabus for v1 — wire to a dedicated outline table if one is added later).

```python
def get_course_outline(course_id: str, db: "AsyncSession") -> "CourseOutlineResult | None":
    """
    Function-calling target exposed to Gemini as a tool. Queries the `courses` table
    for the course matching course_id. Returns None (not empty string) when no outline
    exists — this honestly tells the model the outline is unavailable.

    Note: File Search and this function tool can be active on the same request without
    conflict. The one real incompatibility is File Search + Google's built-in Search-
    grounding tool in the same call — that combination is not used here.
    """
    ...
```

---

## 6. Rate Limits, Quotas & Error Handling

Google's free-tier limits are dynamic per project, not a published fixed table, and enforced per Google Cloud project (all concurrent students share one pool). The design never hardcodes a "safe" number — it reacts to real responses.

**Design decisions:**

- **Single chokepoint.** Every outbound Gemini call — chat turns, outline tool calls, ingestion embedding calls — passes through `GeminiRateLimiter`. No other code calls Gemini directly.
- **Adaptive, not hardcoded.** Tracks real 429s and any rate-limit headers to adjust pacing. Does not assume a fixed RPM/RPD.
- **Fair queuing.** Round-robin across sessions waiting on a slot, so one active student cannot starve others.
- **Honest degradation.** Students see a "tutor is catching up, one moment…" status when queued, with a real error only after `MAX_QUEUE_WAIT_SECONDS` (config).
- **Circuit breaker.** After `CIRCUIT_BREAKER_THRESHOLD` consecutive 429s/5xx, pause all outbound calls for `CIRCUIT_BREAKER_COOLDOWN_SECONDS` (both config).
- **Usage logging.** Every call outcome is written to `GeminiUsageLog` — needed for limiter tuning and paid-tier bill projection.
- **Free → paid is a config flip.** `GEMINI_TIER` env var drives the limiter's queue depth and backoff curve. Changing to paid tier is a config change only.

```python
class GeminiRateLimiter:
    """
    Single chokepoint for all outbound Gemini calls. Config-driven, tier-aware.
    Adapts based on real 429s rather than assuming a fixed rate ceiling.
    """

    async def acquire(self, priority: int = 0) -> None:
        """Block (with bounded wait) until a slot is available.
        Raises QuotaExhausted if MAX_QUEUE_WAIT_SECONDS would be exceeded."""
        ...

    def report_result(self, status_code: int, response_headers: dict) -> None:
        """Feed real response data back — 429s, rate-limit headers, latency —
        so the limiter adapts its pacing from ground truth."""
        ...
```

---

## 7. Data Model

SQLAlchemy 2.0 async style, matching the existing codebase conventions in `src/app/models/`. All tables prefixed `tutor_`. Foreign keys to existing tables reference the actual table names confirmed from the codebase (`users`, `course_offerings`, `courses`, `materials`).

```python
# src/app/models/tutor.py

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class ChatSession(Base, TimestampMixin):
    """An isolated tutor conversation between one student and one course offering."""

    __tablename__ = "tutor_chat_sessions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    # --- FK to existing tables (confirmed names) ---
    student_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    offering_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("course_offerings.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # --- Session tree (fork support) ---
    parent_session_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tutor_chat_sessions.id", ondelete="SET NULL"), nullable=True
    )
    fork_origin_message_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True  # FK set after ChatMessage table exists
    )
    fork_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    title: Mapped[str | None] = mapped_column(String(300), nullable=True)

    # --- Gemini interaction state ---
    last_gemini_interaction_id: Mapped[str | None] = mapped_column(String(500), nullable=True)
    last_interaction_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    rolling_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    message_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")

    messages: Mapped[list[ChatMessage]] = relationship("ChatMessage", back_populates="session", lazy="noload")
    parent: Mapped[ChatSession | None] = relationship("ChatSession", remote_side="ChatSession.id", lazy="noload")


class ChatMessage(Base):
    """A single turn in a ChatSession — student, tutor, or tool."""

    __tablename__ = "tutor_chat_messages"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tutor_chat_sessions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    role: Mapped[str] = mapped_column(
        String(20), nullable=False, doc="student | tutor | tool"
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    gemini_interaction_id: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # Stores: tool calls made, citations returned, fork_suggestion payload, token counts
    metadata_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    session: Mapped[ChatSession] = relationship("ChatSession", back_populates="messages", lazy="noload")


class CourseFileSearchStore(Base, TimestampMixin):
    """Tracks the Gemini File Search store for a CourseOffering."""

    __tablename__ = "tutor_course_file_search_stores"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    offering_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("course_offerings.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    gemini_store_name: Mapped[str] = mapped_column(String(500), nullable=False)
    # Reserved for v2 per-course stance overrides (§2) — null means use global default
    system_prompt_override: Mapped[str | None] = mapped_column(Text, nullable=True)


class MaterialIndexStatus(Base, TimestampMixin):
    """Tracks per-material indexing status into File Search."""

    __tablename__ = "tutor_material_index_status"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    material_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("materials.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    offering_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("course_offerings.id", ondelete="CASCADE"), nullable=False, index=True
    )
    source_url: Mapped[str] = mapped_column(String(1000), nullable=False)
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, doc="pending | indexed | failed | stale_needs_reindex"
    )
    gemini_document_name: Mapped[str | None] = mapped_column(String(500), nullable=True)
    last_indexed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)


class GeminiUsageLog(Base):
    """Records every outbound Gemini call for quota monitoring and billing projection."""

    __tablename__ = "tutor_gemini_usage_log"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True, index=True)
    call_type: Mapped[str] = mapped_column(
        String(30), nullable=False, doc="chat_turn | summary | outline_tool | ingestion"
    )
    status_code: Mapped[int | None] = mapped_column(Integer, nullable=True)
    was_rate_limited: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    prompt_token_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    candidate_token_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
```

**New config values** (added to `settings` in `config.py`):

```python
GEMINI_MODEL: str = "gemini-2.5-flash"
GEMINI_TIER: str = "free"                        # "free" | "paid" — drives limiter behaviour
GEMINI_RETENTION_SAFETY_MARGIN_HOURS: int = 18   # keep under free tier's ~24h window
GEMINI_SHORT_SESSION_TURN_THRESHOLD: int = 6
GEMINI_SUMMARY_COMPACT_INTERVAL: int = 10
GEMINI_SUMMARY_STALENESS_TURNS: int = 2
GEMINI_MAX_QUEUE_WAIT_SECONDS: int = 30
GEMINI_CIRCUIT_BREAKER_THRESHOLD: int = 5
GEMINI_CIRCUIT_BREAKER_COOLDOWN_SECONDS: int = 60
```

---

## 8. Security & Integration Boundary

**Authentication:** The tutor router uses the existing `AuthorizedStudent` dependency from `src/app/dependencies.py`. No additional token validation is needed — the existing `get_current_user` → `get_student` chain handles it.

**Authorization:** Before creating a session or querying a course offering's File Search store, the Tutor Service verifies the student has an `approved` `CourseRegistration` row for `offering_id`. This check lives in the Tutor Service, not the router, so it applies regardless of call path.

**Gemini API key:** `settings.GEMINI_API_KEY` (already in `config.py`). Used server-side only, inside `GeminiClientWrapper` exclusively — never returned to the client.

**Free-tier data-use risk (pilot-phase accepted risk):** On the free tier, Google's terms permit using prompts and outputs to improve their products. Real student conversations and real course materials will flow through the system during the pilot. This is a **known and accepted risk for the pilot phase only**, on the understanding that:

1. The pilot uses a small, controlled student cohort.
2. The system transitions to a paid tier before broader rollout (§9), which changes the data-use terms.
3. Lecturers onboarding pilot courses are informed that AI-assisted features use the Gemini API under its standard free-tier terms.

---

## 9. Rollout Plan

**Phase 1 (now — pilot):** Free tier, single Gemini project, adaptive rate limiter active. Pilot with one or two course offerings. Verify File Search store limits in AI Studio, run format smoke-tests (DOCX/PPTX/XLSX), and validate the OCR pre-pass for any scanned materials before onboarding additional courses.

**Phase 2 (pre-production):** Upgrade to paid tier before real launch.

- Change `GEMINI_TIER=paid` and `GEMINI_MODEL` if upgrading to a newer model.
- Relax `GEMINI_MAX_QUEUE_WAIT_SECONDS`, `GEMINI_CIRCUIT_BREAKER_THRESHOLD` to reflect the higher ceiling.
- Revisit `GEMINI_RETENTION_SAFETY_MARGIN_HOURS`: paid tier retains interactions for 55 days, so the summary-replay path will rarely fire — keep the code, adjust the margin.
- Revisit `system_prompt_override` activation for per-course stance tuning if lecturers have requested it.
