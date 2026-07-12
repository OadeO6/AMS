"""Auto-grading orchestration service.

Responsibilities
----------------
- enqueue_for_grading        — queue one submission for AI grading.
- enqueue_ungraded_for_task  — find all submissions not yet graded with the
                               current marking guide and enqueue them.
- invalidate_ai_grades       — wipe stale SubQuestionGrade rows and reset
                               submission statuses before a guide is replaced.

The actual grading work runs in the ARQ worker via ``grade_submission_task``.
This service only manages the DB state and queue interactions.
"""

from __future__ import annotations

import uuid
from datetime import datetime, UTC

import structlog
from arq import ArqRedis
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.task import Submission, SubQuestionGrade
from app.repositories.task import SubmissionRepository, SubQuestionGradeRepository

log = structlog.get_logger()


class AutoGradingService:
    """Stateless orchestrator — all DB interactions go through repositories."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._sub_repo = SubmissionRepository(session)
        self._grade_repo = SubQuestionGradeRepository(session)

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    async def enqueue_for_grading(
        self,
        submission_id: uuid.UUID,
        arq: ArqRedis,
    ) -> None:
        """Set the submission status to pending_ai_grade and enqueue the worker job.

        Safe to call more than once — the worker will check the current guide
        ID at runtime and abort if the guide has changed in the meantime.
        """
        sub = await self._sub_repo.get_by_id(submission_id)
        if sub is None:
            log.warning("auto_grade.enqueue.submission_not_found", submission_id=str(submission_id))
            return

        await self._sub_repo.update(sub, grading_status="pending_ai_grade")
        await arq.enqueue_job("grade_submission_task", submission_id=str(submission_id))

        log.info(
            "auto_grade.enqueued",
            submission_id=str(submission_id),
            task_id=str(sub.task_id),
        )

    async def enqueue_ungraded_for_task(
        self,
        task_id: uuid.UUID,
        marking_guide_id: uuid.UUID,
        arq: ArqRedis,
    ) -> int:
        """Find all submissions that need grading under the given marking guide
        and enqueue a job for each one.

        Returns the number of jobs enqueued.
        """
        submissions = await self._sub_repo.list_pending_ai_grading(task_id, marking_guide_id)
        count = 0
        for sub in submissions:
            await self._sub_repo.update(sub, grading_status="pending_ai_grade")
            await arq.enqueue_job("grade_submission_task", submission_id=str(sub.id))
            count += 1

        log.info(
            "auto_grade.bulk_enqueued",
            task_id=str(task_id),
            marking_guide_id=str(marking_guide_id),
            enqueued_count=count,
        )
        return count

    async def invalidate_ai_grades(
        self,
        task_id: uuid.UUID,
        old_marking_guide_id: uuid.UUID,
    ) -> dict[str, int]:
        """Delete all SubQuestionGrade rows tied to the old marking guide and
        reset the affected submissions back to ``ungraded``.

        This MUST be called before persisting a new/updated marking guide so
        that stale AI scores do not linger.

        Returns
        -------
        dict with keys ``grades_deleted`` and ``submissions_reset``.
        """
        # 1. Delete stale grade rows
        grades_deleted = await self._grade_repo.delete_ai_grades_for_task(
            task_id, old_marking_guide_id
        )

        # 2. Reset submissions that were graded with the old guide
        result = await self._session.execute(
            update(Submission)
            .where(
                Submission.task_id == task_id,
                Submission.marking_guide_id == old_marking_guide_id,
                Submission.grading_status.in_(["ai_graded", "pending_ai_grade"]),
            )
            .values(
                grading_status="ungraded",
                total_score=None,
                graded_at=None,
            )
        )
        submissions_reset = result.rowcount
        await self._session.flush()

        log.info(
            "auto_grade.invalidated",
            task_id=str(task_id),
            old_marking_guide_id=str(old_marking_guide_id),
            grades_deleted=grades_deleted,
            submissions_reset=submissions_reset,
        )
        return {
            "grades_deleted": grades_deleted,
            "submissions_reset": submissions_reset,
        }
