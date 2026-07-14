"""Repositories for Task, Question, Submission, MarkingGuide, and SubQuestionGrade models."""

from __future__ import annotations

import uuid
from collections.abc import Sequence

from sqlalchemy import and_, delete, select

from app.models.task import MarkingGuide, Question, Submission, SubQuestionGrade, Task
from app.repositories.base import BaseRepository


class TaskRepository(BaseRepository[Task]):
    def __init__(self, session) -> None:
        super().__init__(model=Task, session=session)

    async def list_by_offering(
        self, offering_id: uuid.UUID, status: str | None = None, search: str | None = None
    ) -> Sequence[Task]:
        query = select(Task).where(Task.offering_id == offering_id)
        if status:
            query = query.where(Task.status == status)
        if search:
            query = query.where(Task.title.ilike(f"%{search}%"))
        
        result = await self._session.scalars(query.order_by(Task.created_at))
        return result.all()


class QuestionRepository(BaseRepository[Question]):
    def __init__(self, session) -> None:
        super().__init__(model=Question, session=session)

    async def list_by_task(self, task_id: uuid.UUID) -> Sequence[Question]:
        """Return all questions (main + sub) for a task."""
        result = await self._session.scalars(select(Question).where(Question.task_id == task_id))
        return result.all()

    async def list_main_questions(self, task_id: uuid.UUID) -> Sequence[Question]:
        """Return only main questions (parent_question_id IS NULL)."""
        result = await self._session.scalars(
            select(Question).where(
                and_(Question.task_id == task_id, Question.parent_question_id.is_(None))
            )
        )
        return result.all()

    async def list_sub_questions(self, parent_question_id: uuid.UUID) -> Sequence[Question]:
        """Return sub-questions for a given main question."""
        result = await self._session.scalars(
            select(Question).where(Question.parent_question_id == parent_question_id)
        )
        return result.all()

    async def delete_by_task(self, task_id: uuid.UUID) -> None:
        """Delete all questions for a task (main and sub)."""
        await self._session.execute(delete(Question).where(Question.task_id == task_id))
        await self._session.flush()


class SubmissionRepository(BaseRepository[Submission]):
    def __init__(self, session) -> None:
        super().__init__(model=Submission, session=session)

    async def list_by_task(
        self,
        task_id: uuid.UUID,
        graded: bool | None = None,
        is_late: bool | None = None,
    ) -> Sequence[Submission]:
        query = select(Submission).where(Submission.task_id == task_id)
        if graded is True:
            query = query.where(Submission.grading_status != "ungraded")
        elif graded is False:
            query = query.where(Submission.grading_status == "ungraded")
        if is_late is not None:
            query = query.where(Submission.is_late == is_late)
        result = await self._session.scalars(query)
        return result.all()

    async def get_by_student_and_task(
        self, student_id: uuid.UUID, task_id: uuid.UUID
    ) -> Submission | None:
        return await self._session.scalar(
            select(Submission).where(
                and_(Submission.student_id == student_id, Submission.task_id == task_id)
            )
        )

    async def list_ai_graded(self, task_id: uuid.UUID) -> Sequence[Submission]:
        """Return submissions in ai_graded status (ready for teacher approval)."""
        result = await self._session.scalars(
            select(Submission).where(
                and_(Submission.task_id == task_id, Submission.grading_status == "ai_graded")
            )
        )
        return result.all()

    async def list_by_ids(self, submission_ids: list[uuid.UUID]) -> Sequence[Submission]:
        result = await self._session.scalars(
            select(Submission).where(Submission.id.in_(submission_ids))
        )
        return result.all()

    async def list_pending_ai_grading(
        self, task_id: uuid.UUID, marking_guide_id: uuid.UUID
    ) -> Sequence[Submission]:
        """Return submissions that have NOT yet been graded with the given marking guide.

        A submission needs (re-)grading if:
        - It has a file to grade (file_url is not null)
        - Its grading_status is not yet finalised (not approved / manually_adjusted)
        - It was NOT graded with the *current* marking guide
          (either marking_guide_id differs, or status is ungraded/pending_ai_grade)
        """
        result = await self._session.scalars(
            select(Submission).where(
                Submission.task_id == task_id,
                Submission.file_url.isnot(None),
                Submission.grading_status.notin_(["approved", "manually_adjusted"]),
                # Needs re-grading if it points to a different (old) guide or not yet graded
                (Submission.marking_guide_id != marking_guide_id)
                | Submission.marking_guide_id.is_(None)
                | Submission.grading_status.in_(["ungraded", "pending_ai_grade"]),
            )
        )
        return result.all()


class MarkingGuideRepository(BaseRepository[MarkingGuide]):
    def __init__(self, session) -> None:
        super().__init__(model=MarkingGuide, session=session)

    async def list_by_task(self, task_id: uuid.UUID) -> Sequence[MarkingGuide]:
        result = await self._session.scalars(
            select(MarkingGuide)
            .where(MarkingGuide.task_id == task_id)
            .order_by(MarkingGuide.created_at.desc())
        )
        return result.all()

    async def get_by_task(self, task_id: uuid.UUID) -> MarkingGuide | None:
        """Return the single MarkingGuide for a task (1:1 design)."""
        return await self._session.scalar(
            select(MarkingGuide).where(MarkingGuide.task_id == task_id)
        )


class SubQuestionGradeRepository(BaseRepository[SubQuestionGrade]):
    def __init__(self, session) -> None:
        super().__init__(model=SubQuestionGrade, session=session)

    async def list_by_submission(self, submission_id: uuid.UUID) -> Sequence[SubQuestionGrade]:
        result = await self._session.scalars(
            select(SubQuestionGrade).where(SubQuestionGrade.submission_id == submission_id)
        )
        return result.all()

    async def get_by_submission_and_question(
        self, submission_id: uuid.UUID, question_id: uuid.UUID
    ) -> SubQuestionGrade | None:
        return await self._session.scalar(
            select(SubQuestionGrade).where(
                and_(
                    SubQuestionGrade.submission_id == submission_id,
                    SubQuestionGrade.question_id == question_id,
                )
            )
        )

    async def list_by_submission_ids(
        self, submission_ids: list[uuid.UUID]
    ) -> Sequence[SubQuestionGrade]:
        result = await self._session.scalars(
            select(SubQuestionGrade).where(SubQuestionGrade.submission_id.in_(submission_ids))
        )
        return result.all()

    async def delete_ai_grades_for_task(
        self, task_id: uuid.UUID, marking_guide_id: uuid.UUID
    ) -> int:
        """Delete all AI-produced SubQuestionGrade rows for submissions graded by the
        given marking guide. Returns the number of rows deleted.

        Called when the marking guide content is replaced so that stale AI scores
        do not linger.
        """
        from sqlalchemy import delete as sa_delete

        # First, find the affected submission IDs
        sub_ids_result = await self._session.scalars(
            select(Submission.id).where(
                Submission.task_id == task_id,
                Submission.marking_guide_id == marking_guide_id,
            )
        )
        sub_ids = list(sub_ids_result.all())
        if not sub_ids:
            return 0

        result = await self._session.execute(
            sa_delete(SubQuestionGrade).where(
                SubQuestionGrade.submission_id.in_(sub_ids),
                SubQuestionGrade.marking_guide_id == marking_guide_id,
            )
        )
        await self._session.flush()
        return result.rowcount
