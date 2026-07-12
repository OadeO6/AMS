"""
ARQ background task definitions.

ARQ is a Redis-backed async task queue already present in this project.
Tasks are plain async functions; the worker process runs them concurrently.

Worker process
--------------
    uv run arq app.workers.tasks.WorkerSettings

Enqueuing from application code
--------------------------------
    from app.core.arq_pool import get_arq_pool      # or use ArqPool dependency
    arq = await get_arq_pool()
    await arq.enqueue_job("deliver_notification", user_id=..., ...)

    # Or, more ergonomically via the emitter:
    from app.services.notification import NotificationEmitter, NotificationEvent
    emitter = NotificationEmitter(arq)
    await emitter.emit(NotificationEvent.GRADE_PUBLISHED, user_id=..., course_name=...)
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

import structlog
from arq.connections import RedisSettings
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from app.config import settings

log = structlog.get_logger()


# ---------------------------------------------------------------------------
# Worker lifecycle hooks
# ---------------------------------------------------------------------------


async def startup(ctx: dict[str, Any]) -> None:
    """Create shared resources injected into every job's context dict."""
    engine: AsyncEngine = create_async_engine(
        settings.DATABASE_URL,
        pool_size=5,
        max_overflow=10,
        pool_pre_ping=True,
    )
    ctx["engine"] = engine
    ctx["session_factory"] = async_sessionmaker(engine, expire_on_commit=False)
    log.info("arq.worker.startup", dsn=settings.DATABASE_URL.split("@")[-1])


async def shutdown(ctx: dict[str, Any]) -> None:
    """Dispose the DB engine cleanly on worker exit."""
    engine: AsyncEngine | None = ctx.get("engine")
    if engine is not None:
        await engine.dispose()
    log.info("arq.worker.shutdown")


# ---------------------------------------------------------------------------
# Notification topic expansion task
# ---------------------------------------------------------------------------


async def expand_topic_event(
    ctx: dict[str, Any],
    *,
    event: str,
    topic_type: str,
    topic_id: str,
    **payload: Any,
) -> None:
    """ARQ task: expand a topic into individual users and dispatch notifications.
    
    Queries the database (safely outside the web request cycle) to find all users
    who should receive a broadcast message based on the topic.
    """
    from app.services.notification.events import NotificationEvent
    from app.services.notification.registry import EVENT_REGISTRY

    config = EVENT_REGISTRY.get(NotificationEvent(event))
    if config is None:
        log.error("expand_topic_event.unknown_event", event=event)
        return

    title, body = config.render(payload)
    session_factory: async_sessionmaker[AsyncSession] = ctx["session_factory"]
    arq_redis = ctx["redis"]

    user_ids: list[str] = []

    # 1. Expand the topic
    if topic_type == "course_offering":
        import uuid
        from sqlalchemy import select
        from app.models.course import CourseRegistration

        offering_uuid = uuid.UUID(topic_id)
        async with session_factory() as session:
            stmt = select(CourseRegistration.student_id).where(
                CourseRegistration.offering_id == offering_uuid,
                CourseRegistration.status == "approved"
            )
            result = await session.execute(stmt)
            user_ids = [str(row[0]) for row in result.all()]
    else:
        log.error("expand_topic_event.unknown_topic_type", topic_type=topic_type)
        return

    log.info(
        "expand_topic_event.expanded",
        notification_event=event,
        topic_type=topic_type,
        topic_id=topic_id,
        user_count=len(user_ids)
    )

    # 2. Fan out jobs per-user and per-channel
    for uid in user_ids:
        for channel in config.channels:
            try:
                await arq_redis.enqueue_job(
                    "deliver_notification",
                    user_id=uid,
                    event=event,
                    channel=str(channel),
                    title=title,
                    body=body,
                    data=payload,
                )
            except Exception:
                log.exception(
                    "expand_topic_event.enqueue_failed",
                    notification_event=event,
                    channel=str(channel),
                    user_id=uid,
                )


# ---------------------------------------------------------------------------
# Notification delivery task
# ---------------------------------------------------------------------------


async def deliver_notification(
    ctx: dict[str, Any],
    *,
    user_id: str,
    event: str,
    channel: str,
    title: str,
    body: str,
    data: dict[str, Any],
) -> None:
    """ARQ task: persist a Notification row and dispatch it to its channel.

    Flow
    ----
    1. Open a DB transaction.
    2. Create a ``Notification`` row with status=PENDING.
    3. Resolve the User row to get contact details (email, phone).
    4. Build a ``DeliveryContext`` and call the channel's ``send()``.
    5. Mark the row SENT on success, FAILED on exception.

    ARQ will retry this task up to ``WorkerSettings.max_tries`` times on
    unhandled exceptions (transient network errors, DB timeouts, etc.).
    ``ChannelDeliveryError`` is also retriable — the channel raises it only
    after it has exhausted its own retry attempts.

    Parameters
    ----------
    user_id:
        String representation of the target user UUID.
    event:
        Dot-notated event name (``NotificationEvent`` value).
    channel:
        Channel identifier (``NotificationChannel`` value).
    title:
        Pre-rendered notification title.
    body:
        Pre-rendered notification body.
    data:
        Original emit() kwargs stored as JSONB for deep-linking.
    """
    from app.models.notification import Notification, NotificationChannel, NotificationStatus
    from app.models.user import User
    from app.services.notification.context import DeliveryContext
    from app.services.notification.events import NotificationEvent

    session_factory: async_sessionmaker[AsyncSession] = ctx["session_factory"]
    uid = uuid.UUID(user_id)

    async with session_factory() as session:
        async with session.begin():

            # ------------------------------------------------------------------
            # 1. Create the Notification record (status = PENDING)
            # ------------------------------------------------------------------
            notif = Notification(
                user_id=uid,
                event=event,
                channel=channel,
                title=title,
                body=body,
                data=data,
                status=NotificationStatus.PENDING,
            )
            session.add(notif)
            await session.flush()
            await session.refresh(notif)

            notification_id: uuid.UUID = notif.id

            # ------------------------------------------------------------------
            # 2. Resolve the User row for contact details
            # ------------------------------------------------------------------
            user: User | None = await session.get(User, uid)
            if user is None:
                log.error(
                    "deliver_notification.user_not_found",
                    user_id=user_id,
                    notification_id=str(notification_id),
                )
                notif.status = NotificationStatus.FAILED
                notif.failed_at = datetime.now(timezone.utc)
                notif.failure_reason = f"User {user_id} not found"
                return

            # ------------------------------------------------------------------
            # 3. Build DeliveryContext
            # ------------------------------------------------------------------
            delivery_ctx = DeliveryContext(
                notification_id=notification_id,
                user_id=uid,
                event=NotificationEvent(event),
                channel=NotificationChannel(channel),
                title=title,
                body=body,
                data=data,
                recipient_email=getattr(user, "email", None),
                # Assumes an optional phone_number field on User.
                # If your User model doesn't have it yet, this safely returns None.
                recipient_phone=getattr(user, "phone_number", None),
            )

            # ------------------------------------------------------------------
            # 4. Dispatch to the correct channel
            # ------------------------------------------------------------------
            ch = _resolve_channel(NotificationChannel(channel), session)

            try:
                await ch.send(delivery_ctx)

                notif.status = NotificationStatus.SENT
                notif.sent_at = datetime.now(timezone.utc)
                log.info(
                    "deliver_notification.sent",
                    notification_event=event,
                    channel=channel,
                    user_id=user_id,
                    notification_id=str(notification_id),
                )

            except Exception as exc:
                notif.status = NotificationStatus.FAILED
                notif.failed_at = datetime.now(timezone.utc)
                notif.failure_reason = str(exc)[:500]
                log.exception(
                    "deliver_notification.failed",
                    notification_event=event,
                    channel=channel,
                    user_id=user_id,
                    notification_id=str(notification_id),
                    error=str(exc),
                )
                raise  # re-raise so ARQ can retry


def _resolve_channel(
    channel: "NotificationChannel",
    session: AsyncSession,
) -> "AbstractChannel":
    """Factory: map a NotificationChannel enum value to its implementation."""
    from app.models.notification import NotificationChannel
    from app.services.notification.channels.base import AbstractChannel
    from app.services.notification.channels.email import EmailChannel
    from app.services.notification.channels.inapp import InAppChannel
    from app.services.notification.channels.push import PushChannel
    from app.services.notification.channels.sms import SmsChannel

    match channel:
        case NotificationChannel.INAPP:
            return InAppChannel()
        case NotificationChannel.EMAIL:
            return EmailChannel()
        case NotificationChannel.PUSH:
            return PushChannel(session)
        case NotificationChannel.SMS:
            return SmsChannel()
        case _:
            raise ValueError(f"Unknown channel: {channel!r}")


# ---------------------------------------------------------------------------
# Existing placeholder task (keep for backwards compat)
# ---------------------------------------------------------------------------


async def example_task(ctx: dict[str, object], message: str) -> str:
    """Placeholder task — replace with real business logic."""
    log.info("example_task.running", message=message)
    return f"processed: {message}"


# ---------------------------------------------------------------------------
# Tutor Material Ingestion task
# ---------------------------------------------------------------------------

async def ingest_material_task(ctx: dict[str, Any], material_id: str) -> None:
    """ARQ task: Fetch, upload, and index a Material for the AI Tutor."""
    from app.services.tutor_ingestion import TutorIngestionService
    from app.services.gemini_wrapper import GeminiClientWrapper
    from app.services.gemini_rate_limiter import GeminiRateLimiter
    from app.config import settings
    import uuid

    session_factory: async_sessionmaker[AsyncSession] = ctx["session_factory"]
    mat_uuid = uuid.UUID(material_id)

    rate_limiter = GeminiRateLimiter()
    rate_limiter.start()
    wrapper = GeminiClientWrapper(
        api_key=settings.GEMINI_API_KEY,
        model_id=settings.GEMINI_MODEL,
        rate_limiter=rate_limiter
    )

    try:
        async with session_factory() as session:
            svc = TutorIngestionService(session, wrapper)
            await svc.ingest_material(mat_uuid)
    finally:
        await rate_limiter.stop()

async def unindex_material_task(ctx: dict[str, Any], material_id: str) -> None:
    """ARQ task: Un-index a Material from the AI Tutor."""
    from app.services.tutor_ingestion import TutorIngestionService
    from app.services.gemini_wrapper import GeminiClientWrapper
    from app.services.gemini_rate_limiter import GeminiRateLimiter
    from app.config import settings
    import uuid

    session_factory: async_sessionmaker[AsyncSession] = ctx["session_factory"]
    mat_uuid = uuid.UUID(material_id)

    rate_limiter = GeminiRateLimiter()
    rate_limiter.start()
    wrapper = GeminiClientWrapper(
        api_key=settings.GEMINI_API_KEY,
        model_id=settings.GEMINI_MODEL,
        rate_limiter=rate_limiter
    )

    try:
        async with session_factory() as session:
            svc = TutorIngestionService(session, wrapper)
            await svc.unindex_material(mat_uuid)
    finally:
        await rate_limiter.stop()


# ---------------------------------------------------------------------------
# Auto-grading task
# ---------------------------------------------------------------------------


async def grade_submission_task(ctx: dict[str, Any], *, submission_id: str) -> None:
    """ARQ task: auto-grade a single student submission via Gemini.

    Flow
    ----
    1. Load Submission → Task → MarkingGuide
    2. Snapshot the current marking guide ID (version-check anchor)
    3. Download + parse the student's submitted file
    4. Build the grading prompt from the marking guide's parsed_json,
       injecting the real Question UUIDs so Gemini can reference them
    5. Call Gemini (GradingResult schema — one score per sub-question)
    6. Version-check: abort writes if the guide was replaced mid-flight
    7. Upsert SubQuestionGrade rows; update Submission totals + status
    """
    import uuid
    import json
    from sqlalchemy import select as sa_select

    from app.config import settings
    from app.models.task import MarkingGuide, Question, Submission, SubQuestionGrade
    from app.repositories.task import SubmissionRepository, SubQuestionGradeRepository, QuestionRepository
    from app.services.gemini_wrapper import GeminiClientWrapper
    from app.services.gemini_rate_limiter import GeminiRateLimiter
    from app.services.task_ai import AutoGradingTaskAIService
    from datetime import datetime, timezone as _tz

    session_factory: async_sessionmaker[AsyncSession] = ctx["session_factory"]
    sub_uuid = uuid.UUID(submission_id)

    rate_limiter = GeminiRateLimiter()
    rate_limiter.start()
    wrapper = GeminiClientWrapper(
        api_key=settings.GEMINI_API_KEY,
        model_id=settings.GEMINI_MODEL,
        rate_limiter=rate_limiter,
    )

    try:
        async with session_factory() as session:
            # ----------------------------------------------------------------
            # 1. Load Submission
            # ----------------------------------------------------------------
            sub_repo = SubmissionRepository(session)
            sub = await sub_repo.get_by_id(sub_uuid)
            if sub is None:
                log.error("auto_grade.started.submission_not_found", submission_id=submission_id)
                return

            task_id = sub.task_id

            # Load Task to get current marking guide pointer
            from app.models.task import Task
            task = await session.get(Task, task_id)
            if task is None:
                log.error("auto_grade.started.task_not_found",
                          submission_id=submission_id, task_id=str(task_id))
                return

            if not task.marking_guide_id:
                log.warning("auto_grade.started.no_marking_guide",
                            submission_id=submission_id, task_id=str(task_id))
                return

            # ----------------------------------------------------------------
            # 2. Snapshot guide ID — used later for version-check
            # ----------------------------------------------------------------
            current_guide_id: uuid.UUID = task.marking_guide_id

            guide = await session.get(MarkingGuide, current_guide_id)
            if guide is None or not guide.parsed_json:
                log.error("auto_grade.started.guide_not_found_or_empty",
                          submission_id=submission_id, guide_id=str(current_guide_id))
                return

            log.info(
                "auto_grade.started",
                submission_id=submission_id,
                task_id=str(task_id),
                marking_guide_id=str(current_guide_id),
                file_url=sub.file_url,
            )

            # ----------------------------------------------------------------
            # 3. Build sub-question UUID → max_score map by joining DB questions
            #    with the marking guide's parsed_json by positional number match.
            #
            #    Marking guide rows have "number" (main) and sub-questions with
            #    "number" fields. We match these against the DB question ordering
            #    to resolve real Question UUIDs.
            # ----------------------------------------------------------------
            q_repo = QuestionRepository(session)
            all_questions = await q_repo.list_by_task(task_id)
            main_qs = [q for q in all_questions if q.parent_question_id is None]
            sub_qs = [q for q in all_questions if q.parent_question_id is not None]

            # Build nested lookup: main_q_number → {sub_q_number → Question}
            sub_q_lookup: dict[int, dict[int, Question]] = {}
            for i, mq in enumerate(main_qs, start=1):
                children = [sq for sq in sub_qs if sq.parent_question_id == mq.id]
                sub_q_lookup[i] = {j: sq for j, sq in enumerate(children, start=1)}

            # Inject _question_id into the guide JSON and build sub_question_map
            sub_question_map: dict[uuid.UUID, float] = {}
            enriched_guide = json.loads(json.dumps(guide.parsed_json))  # deep copy
            for q_entry in enriched_guide:
                q_num = q_entry.get("number")
                for sq_num_idx, sq_entry in enumerate(q_entry.get("sub_questions", []), start=1):
                    sq_num = sq_entry.get("number", sq_num_idx)
                    db_sq = sub_q_lookup.get(q_num, {}).get(sq_num)
                    if db_sq:
                        sq_entry["_question_id"] = str(db_sq.id)
                        sub_question_map[db_sq.id] = float(db_sq.score)

            if not sub_question_map:
                log.error("auto_grade.started.no_sub_questions_resolved",
                          submission_id=submission_id, task_id=str(task_id))
                return

            log.info(
                "auto_grade.file_download_ok",
                submission_id=submission_id,
                file_url=sub.file_url,
            )

            # ----------------------------------------------------------------
            # 4. Call Gemini (document parsing + grading)
            # ----------------------------------------------------------------
            ai_svc = AutoGradingTaskAIService(db=session, wrapper=wrapper)
            grade_results = await ai_svc.grade_submission(
                student_file_url=sub.file_url,
                marking_guide_json=enriched_guide,
                sub_question_map=sub_question_map,
            )

            # ----------------------------------------------------------------
            # 5. Version-check: abort if the guide was replaced mid-flight
            # ----------------------------------------------------------------
            await session.refresh(task)
            if task.marking_guide_id != current_guide_id:
                log.warning(
                    "auto_grade.aborted.guide_changed_mid_flight",
                    submission_id=submission_id,
                    expected_guide=str(current_guide_id),
                    current_guide=str(task.marking_guide_id),
                )
                return

            # ----------------------------------------------------------------
            # 6. Upsert SubQuestionGrade rows
            # ----------------------------------------------------------------
            grade_repo = SubQuestionGradeRepository(session)
            for gr in grade_results:
                existing = await grade_repo.get_by_submission_and_question(
                    sub_uuid, gr.question_id
                )
                if existing:
                    await grade_repo.update(
                        existing,
                        ai_score=gr.score,
                        marking_guide_id=current_guide_id,
                        feedback=gr.review_note,
                    )
                else:
                    await grade_repo.create(
                        submission_id=sub_uuid,
                        question_id=gr.question_id,
                        marking_guide_id=current_guide_id,
                        ai_score=gr.score,
                        feedback=gr.review_note,
                    )

            # ----------------------------------------------------------------
            # 7. Update Submission totals + status
            # ----------------------------------------------------------------
            total_score = sum(gr.score for gr in grade_results)
            await sub_repo.update(
                sub,
                grading_status="ai_graded",
                total_score=total_score,
                graded_at=datetime.now(_tz.utc),
                marking_guide_id=current_guide_id,
            )
            
            await session.commit()

            log.info(
                "auto_grade.grade_saved",
                submission_id=submission_id,
                total_score=total_score,
                question_count=len(grade_results),
            )

    except Exception as exc:
        log.exception(
            "auto_grade.failed",
            submission_id=submission_id,
            error=str(exc),
        )
        raise  # re-raise so ARQ can retry
    finally:
        rate_limiter.stop()

# ---------------------------------------------------------------------------
# ARQ Worker Settings
# ---------------------------------------------------------------------------


class WorkerSettings:
    """ARQ worker configuration.

    Run:
        uv run arq app.workers.tasks.WorkerSettings
    """

    functions = [
        example_task,
        deliver_notification,
        expand_topic_event,
        ingest_material_task,
        unindex_material_task,
        grade_submission_task,
    ]
    redis_settings = RedisSettings.from_dsn(settings.REDIS_URL)
    on_startup = startup
    on_shutdown = shutdown

    max_jobs: int = 20
    job_timeout: int = settings.GEMINI_GRADING_JOB_TIMEOUT  # 600s to accommodate large file downloads
    retry_jobs: bool = True
    max_tries: int = 3           # 3 total attempts before marking failed
    keep_result: int = 3600      # keep job results in Redis for 1 hour
