# Architecture

> Defines the fundamental architecture, stack, and live project structure.
> Quick-reference for new developers. Read this first.
> Large architectural decisions (e.g. AI pipeline, file storage) should go in `/specs/arch/` and be referenced here.

## Developer Instructions

> **How to update:** Update stack decisions as they are finalized. Keep reasoning brief.
> Large architectural decisions (e.g. AI pipeline, file storage strategy) should go in individual
> files under `/specs/arch/` and be referenced here.
>
> **Keep in sync with:** `ENDPOINTS.md`, `DATABASE_SCHEMA.md`, `BUSINESS_RULES.md`, `DOC_HISTORY.md`
> **Update the Folder Structure section** whenever a new module, layer, or significant directory is added.
> Whenever the architecture changes (new layer, new service, stack decision), log the change in `DOC_HISTORY.md`.

---

## System Overview

An academic LMS (Learning Management System) supporting Students, Lecturers, HODs, and Admins.
Core features: course management, task/grading, attendance, AI tutoring, analytics.

---

## Architecture Style

**Monolithic REST API** (modular internals, single deployable)
- Feature-based module structure
- Clear service/controller separation
- Stateless — JWT auth, no server-side sessions

---

## Tech Stack at a Glance

| Layer / Concern | Choice | Reason |
|---|---|---|
| Language | Python 3.12+ | — |
| Framework | FastAPI 0.115+ (async-first) | Async-native, fast, excellent OpenAPI support |
| ASGI Server | Uvicorn (dev) · Gunicorn + Uvicorn workers (prod) | Standard FastAPI deployment |
| Database | PostgreSQL 16 | Relational, reliable, strong async support |
| ORM | SQLAlchemy 2.x async + asyncpg | Async-first, type-safe with Mapped[] API |
| Migrations | Alembic (autogenerate from ORM models) | Pairs with SQLAlchemy |
| Cache / Sessions | Redis 7 via redis-py async | Refresh token storage, future caching |
| Auth | JWT (access, 15 min) + opaque UUID in Redis (refresh, 7 days) | Stateless access + instant refresh invalidation |
| Package Manager | `uv` — `pyproject.toml` + `uv.lock` | Fast, modern Python package management |
| File Storage | MinIO / AWS S3 via `aioboto3` | Async, provider-agnostic, supports presigned URLs |
| AI Provider | TBD | For tutoring + grading |
| Vector DB | TBD | For RAG/material indexing |
| Hosting | TBD | — |

---

## Folder Structure / Project Layout

```
AMS/
├── src/app/                 ← all application source code
│   ├── api/v1/              ← thin route handlers only (no business logic)
│   │   ├── auth.py
│   │   ├── student.py
│   │   ├── lecturer.py
│   │   ├── hod.py
│   │   ├── admin.py
│   │   └── shared.py
│   ├── services/            ← business logic; orchestrates repositories
│   ├── repositories/        ← async DB/Redis access only; zero business logic
│   ├── models/              ← SQLAlchemy ORM models
│   ├── schemas/             ← Pydantic v2 request/response schemas
│   ├── core/                ← DB engine, Redis pool, JWT utils, lifespan hooks
│   ├── middleware/          ← logging, tracing, CORS / rate-limit
│   │   ├── auth             (validates JWT, attaches user)
│   │   ├── active_semester  (blocks writes on inactive semester)
│   │   └── session_owner    (restricts session mutations to owner)
│   ├── workers/             ← ARQ background task definitions
│   ├── config.py            ← single Settings class via lru_cache
│   ├── dependencies.py      ← shared FastAPI Depends() helpers
│   ├── exceptions.py        ← AppException hierarchy + global error handlers
│   └── main.py              ← app factory + lifespan context manager
├── tests/
│   ├── unit/                ← service logic tested with mocked repositories
│   └── integration/         ← real test-DB + Redis (no mocks)
├── alembic/                 ← migration env and version scripts
├── docker/                  ← Dockerfile (multi-stage) + docker-compose
├── docs/                    ← all spec files (ARCHITECTURE.md, ENDPOINTS.md, etc.)
└── .github/workflows/ci.yml ← CI: lint → typecheck → test → docker build
```

> **Rule:** lower layers must never import from higher layers.
> `api/v1/` → `services/` → `repositories/` → DB/Redis

---

## Layered Architecture (strict call direction)

```
HTTP Request
    │
    ▼
Router (api/v1/)      ← validates input, calls service, returns schema
    │
    ▼
Service (services/)   ← business logic, raises AppException on failures
    │
    ▼
Repository (repositories/)  ← async SQLAlchemy / Redis queries only
    │
    ▼
Database / Redis
```

---

## ASCII Architecture Diagram

```
┌─────────────────────────────────────────────────────┐
│                    CLIENT APPS                      │
│         (Web / Mobile — Student, Lecturer,          │
│                    HOD, Admin)                      │
└────────────────────────┬────────────────────────────┘
                         │ HTTPS
                         ▼
┌─────────────────────────────────────────────────────┐
│                   REST API SERVER                   │
│                                                     │
│  ┌──────────┐  ┌──────────┐  ┌──────────────────┐  │
│  │  Auth    │  │ Middleware│  │   Route Modules  │  │
│  │  (JWT)   │  │ (semester,│  │ courses/tasks/   │  │
│  └──────────┘  │  owner)  │  │ sessions/etc.    │  │
│                └──────────┘  └──────────────────┘  │
└────┬──────────────┬──────────────────┬──────────────┘
     │              │                  │
     ▼              ▼                  ▼
┌─────────┐  ┌───────────┐   ┌────────────────┐
│  Main   │  │   File    │   │   AI Services  │
│   DB    │  │  Storage  │   │                │
│         │  │           │   │ ┌────────────┐ │
│ (users, │  │(materials,│   │ │  LLM API   │ │
│ courses,│  │ markguide,│   │ │ (tutoring/ │ │
│ tasks,  │  │ uploads)  │   │ │  grading)  │ │
│ etc.)   │  └───────────┘   │ └────────────┘ │
└─────────┘                  │ ┌────────────┐ │
                             │ │ Vector DB  │ │
                             │ │ (material  │ │
                             │ │  indexing) │ │
                             │ └────────────┘ │
                             └────────────────┘
```

---

## Key Middleware

| Middleware | Purpose | Applied To |
|---|---|---|
| `authGuard` | Validates JWT, attaches user to request | All protected routes |
| `activeSemester` | Blocks writes if no active semester | All POST/PATCH/DELETE under `/courses/:courseId/*` |
| `sessionOwner` | Restricts to session creator | PATCH/DELETE session, POST attendance |
| `authorizedLecturer` | Blocks unauthorized lecturers | All lecturer routes |

---

## Key Design Decisions

### Settings (`src/app/config.py`)
- Single `Settings(BaseSettings)` class. Import the module-level `settings` singleton everywhere.
- `ENVIRONMENT` is a `StrEnum`: `local | staging | production`.
- `DEBUG=True` in production raises a `ValueError` at startup — prevents accidental misconfiguration.

### Database (`src/app/core/database.py`)
- SQLAlchemy 2.x **async** engine + `AsyncSession`.
- All models use `Mapped[T]` / `mapped_column()` — the legacy `Column()` API is banned.
- Every model inherits `Base` **and** `TimestampMixin` (adds `created_at`, `updated_at`).
- Sessions are injected via `Depends(get_db_session)` — never use a global session.

### Auth Flow
1. `POST /api/v1/auth/login` → returns **access token** (JWT, 15 min) + **refresh token** (UUID, stored in Redis for 7 days).
2. `POST /api/v1/auth/refresh` → validates refresh token in Redis, issues new access token.
3. `POST /api/v1/auth/logout` → deletes refresh token from Redis (instant invalidation).
4. Protected routes use `Depends(get_current_user)` declared at **router level**, not per-route.
5. Passwords are bcrypt-hashed (cost factor 12) and **never returned in any response**.

### Error Handling
All domain errors are `AppException` subclasses. A global handler converts them to:
```json
{ "error": "<ERROR_CODE>", "detail": "<human message>" }
```
In production, unhandled exceptions are caught, logged via structlog, and a generic `500` is returned — no stack traces to clients.

### Observability
- **structlog**: JSON in production/staging, coloured console in local.
- Every request is tagged with a `request_id` UUID and logs `method`, `path`, `status_code`, `duration_ms`.
- **OpenTelemetry** (OTLP HTTP): instruments FastAPI, SQLAlchemy, httpx, Redis.
- **Prometheus** metrics exposed at `/metrics`.

### Health Probes
| Endpoint | Auth | Purpose |
|----------|------|---------|
| `GET /healthz` | None | Liveness — always `200 {"status":"ok"}` |
| `GET /readyz` | None | Readiness — `200` only if DB + Redis reachable; else `503` |

---

## Local Development

```bash
# 1. Copy env file and fill in values
cp .env.example .env

# 2. Install dependencies (uv reads pyproject.toml)
uv sync --group dev

# 3. Start backing services
docker compose -f docker/docker-compose.yml up postgres redis -d

# 4. Run migrations
uv run alembic upgrade head

# 5. Start dev server (auto-reload)
uv run uvicorn app.main:app --reload --port 8000
```

---

## Running Tests

```bash
# All tests (unit + integration) with coverage
uv run pytest

# Unit tests only (fast, no DB/Redis needed)
uv run pytest tests/unit/

# Integration tests (need TEST_DATABASE_URL + REDIS_URL in .env)
uv run pytest tests/integration/
```

Coverage target: **≥ 80%** on `services/` and `repositories/` — enforced in CI.

---

## Adding a New Feature

1. **Model** → `src/app/models/<domain>.py` + inherit `Base, TimestampMixin`.
2. **Schema** → `src/app/schemas/<domain>.py` with Pydantic v2.
3. **Repository** → `src/app/repositories/<domain>.py` extending `BaseRepository`.
4. **Service** → `src/app/services/<domain>.py` — business logic only.
5. **Router** → `src/app/api/v1/<domain>.py` — register in `src/app/api/router.py`.
6. **Migration** → `uv run alembic revision --autogenerate -m "add <domain>"`.
7. **Tests** → unit test the service; integration-test the endpoints.
