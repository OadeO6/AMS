"""
Task, Question, Submission, MarkingGuide, and SubQuestionGrade ORM models.

Task:              An assignment attached to a CourseOffering.
Question:          Two-level hierarchy — main questions (parent_question_id=NULL)
                   and sub-questions (parent_question_id=<main id>).
Submission:        One file submission per student per task.
MarkingGuide:      1:1 with Task. Created once, replaced by delete+create.
SubQuestionGrade:  Dual-score record (ai_score + real_score) per sub-question
                   per submission.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class Task(Base, TimestampMixin):
    """An assignment / assessment for a CourseOffering.

    Lifecycle: draft → published → closed
    - draft:     task is editable; not visible to students.
    - published: task is live; task + questions become immutable.
    - closed:    submissions no longer accepted (unless allow_late_submission=True).

    marking_guide_id points to the single MarkingGuide for this task (1:1).
    FK is added after table creation to break the circular reference.
    """

    __tablename__ = "tasks"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    offering_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("course_offerings.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    session_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("class_sessions.id", ondelete="SET NULL"),
        nullable=True,
        default=None,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    due_date: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, default=None
    )
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="draft", server_default="draft",
        doc="draft | published | closed",
    )
    published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, default=None
    )
    allow_late_submission: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    ai_grading: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    marking_guide_outdated: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false",
        doc="True if task questions were updated after marking guide creation."
    )
    # 1:1 FK to MarkingGuide. NULL = no guide yet.
    # Added via use_alter / post-creation FK to break circular dependency.
    marking_guide_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("marking_guides.id", ondelete="SET NULL", use_alter=True, name="fk_tasks_marking_guide"),
        nullable=True,
        default=None,
    )

    def __repr__(self) -> str:
        return f"<Task id={self.id!s} title={self.title!r} status={self.status!r}>"


class Question(Base):
    """A question within a Task — either a main question or a sub-question.

    Two-level hierarchy:
    - Main question:  parent_question_id = NULL.
    - Sub-question:   parent_question_id = <main question id>.

    score is carried on sub-questions. Main question score = sum(sub.score).
    """

    __tablename__ = "questions"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    parent_question_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("questions.id", ondelete="CASCADE"),
        nullable=True,
        default=None,
        index=True,
        doc="NULL for main questions; references the parent main question for sub-questions.",
    )
    text: Mapped[str] = mapped_column(Text, nullable=False)
    score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)

    def __repr__(self) -> str:
        label = "main" if self.parent_question_id is None else "sub"
        return f"<Question({label}) id={self.id!s}>"


class MarkingGuide(Base, TimestampMixin):
    """The marking guide for a Task (1:1 relationship).

    Created by passing a file_url, raw_text, or a manual questions list.
    The service parses the source and stores the structured result in parsed_json.

    parsed_json shape (list of MarkingGuideQuestion):
        [
            {
                "number": 1,
                "text": "Main question text",
                "score": 10,
                "sub_questions": [
                    {
                        "number": 1,
                        "text": "Sub-question text",
                        "score": 5,
                        "sample_answer": "...",
                        "marking_note": "..."
                    }
                ]
            }
        ]

    To replace a guide: delete it and create a new one.
    """

    __tablename__ = "marking_guides"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
        unique=True,  # enforce 1:1
    )
    file_url: Mapped[str | None] = mapped_column(
        String(1000), nullable=True, default=None,
        doc="URL of the uploaded marking guide document, if provided.",
    )
    raw_text: Mapped[str | None] = mapped_column(
        Text, nullable=True, default=None,
        doc="Raw text input for the marking guide, if provided instead of a file.",
    )
    parsed_json: Mapped[dict | None] = mapped_column(
        JSONB, nullable=True, default=None,
        doc="Structured guide content keyed by sub-question label, e.g. '1.1'.",
    )

    def __repr__(self) -> str:
        return f"<MarkingGuide id={self.id!s} task={self.task_id!s}>"


class Submission(Base, TimestampMixin):
    """A student's submission for a Task — one file per task.

    grading_status workflow:
    - ungraded:          submitted, no grading yet.
    - ai_graded:         autograder has produced ai_score entries.
    - approved:          teacher approved all ai_scores → real_score copied.
    - manually_adjusted: teacher directly edited at least one sub_score.

    is_late is set permanently at submission time.
    marking_guide_id records which guide was active when grading last ran.
    """

    __tablename__ = "submissions"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    student_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    file_url: Mapped[str | None] = mapped_column(String(1000), nullable=True, default=None)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    is_late: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    grading_status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="ungraded", server_default="ungraded",
        doc="ungraded | ai_graded | approved | manually_adjusted",
    )
    total_score: Mapped[float | None] = mapped_column(Float, nullable=True, default=None)
    graded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, default=None
    )
    marking_guide_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("marking_guides.id", ondelete="SET NULL"),
        nullable=True,
        default=None,
    )

    def __repr__(self) -> str:
        return f"<Submission id={self.id!s} status={self.grading_status!r} late={self.is_late}>"


class SubQuestionGrade(Base, TimestampMixin):
    """Dual-score grade record for one sub-question within one submission.

    ai_score:   Produced by the autograder.
    real_score: The official score (copied from ai_score on approve, or set directly on manual override).
    """

    __tablename__ = "sub_question_grades"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    submission_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("submissions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    question_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("questions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    marking_guide_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("marking_guides.id", ondelete="SET NULL"),
        nullable=True,
        default=None,
    )
    ai_score: Mapped[float | None] = mapped_column(Float, nullable=True, default=None)
    real_score: Mapped[float | None] = mapped_column(Float, nullable=True, default=None)
    feedback: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)

    def __repr__(self) -> str:
        return (
            f"<SubQuestionGrade id={self.id!s} "
            f"sub={self.question_id!s} ai={self.ai_score} real={self.real_score}>"
        )
