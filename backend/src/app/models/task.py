# src/app/models/task.py
"""
Task, Question, Submission, MarkingGuide, and SubQuestionGrade ORM models.

Task:              An assignment attached to a CourseOffering (optionally to a ClassSession).
Question:          A single question (main) or sub-question within a Task.
                   Two-level hierarchy: main questions have parent_question_id = NULL;
                   sub-questions reference their parent via parent_question_id.
Submission:        A student's file submission for a Task. One file per task — no per-question answers.
MarkingGuide:      A versioned marking guide for a Task. Multiple versions per task;
                   one can be active at a time.
SubQuestionGrade:  Dual-score record (ai_score + real_score) per sub-question per submission.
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
                 Requires due_date to be set before publish.
    - closed:    derived from due_date passing (or explicitly via future action).
                 allow_late_submission controls whether submissions are still accepted.

    total_score is computed (sum of sub-question scores) — never stored here.
    active_marking_guide_id points to whichever MarkingGuide version is currently in use.
    This FK is set deliberately after task creation (teacher creates guide, then activates it).
    """

    __tablename__ = "tasks"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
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
    # due_date is nullable at creation — must be set before task can be published.
    due_date: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        default=None,
    )
    # Lifecycle state: draft → published → closed
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="draft",
        server_default="draft",
        doc="draft | published | closed",
    )
    published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        default=None,
        doc="Set once when the task transitions from draft → published.",
    )
    # Late submission toggle — can be changed at any task status (not locked at publish).
    allow_late_submission: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
        doc="When true, submissions after due_date are accepted and flagged is_late=true.",
    )
    # AI grading toggle — controls whether autograding runs for this task.
    ai_grading: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
        doc="When true, autograding runs against the active marking guide on submission.",
    )
    # Points to the currently active MarkingGuide version for this task.
    # NULL means no guide has been activated yet.
    # Uses use_alter=True in migration to break the circular FK (tasks ↔ marking_guides).
    active_marking_guide_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("marking_guides.id", ondelete="SET NULL", use_alter=True, name="fk_tasks_active_guide"),
        nullable=True,
        default=None,
        index=False,
        doc="FK to the currently active MarkingGuide. Null until teacher activates one.",
    )

    def __repr__(self) -> str:
        return f"<Task id={self.id!s} title={self.title!r} status={self.status!r}>"


class Question(Base):
    """A question within a Task — either a main question or a sub-question.

    Two-level hierarchy:
    - Main question:  parent_question_id = NULL. Label shown to teacher as Q1, Q2, ...
    - Sub-question:   parent_question_id = <main question id>. Label shown as 1.1, 1.2, ...

    Every main question must have ≥1 sub-question before the task can be published.
    score is carried on sub-questions only. Main question score = sum(sub.score).

    Students never see this hierarchy — the frontend flattens it for the submission view.
    """

    __tablename__ = "questions"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # Self-referential FK: NULL = main question, set = sub-question of the referenced main question.
    parent_question_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("questions.id", ondelete="CASCADE"),
        nullable=True,
        default=None,
        index=True,
        doc="NULL for main questions; references the parent main question for sub-questions.",
    )
    text: Mapped[str] = mapped_column(Text, nullable=False)
    # score is meaningful on sub-questions. For main questions, set 0 (derived on read).
    score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)

    def __repr__(self) -> str:
        if self.parent_question_id is None:
            return f"<Question(main) id={self.id!s}>"
        return f"<Question(sub) id={self.id!s} parent={self.parent_question_id!s}>"


class MarkingGuide(Base, TimestampMixin):
    """A versioned marking guide for a Task.

    Multiple versions can exist per task; only one can have status='active' at a time.
    Guides are immutable once created — to change, create a new version and activate it.

    Statuses:
    - pending_preview: created but not yet reviewed/activated by teacher.
    - active:          currently in use for autograding.
    - archived:        superseded by a newer active guide (never deleted).

    parsed_json holds structured sample answers + marking notes per sub-question,
    produced either by document parsing or manual fill.
    """

    __tablename__ = "marking_guides"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # Null when created via manual fill path (no uploaded document).
    file_url: Mapped[str | None] = mapped_column(
        String(1000),
        nullable=True,
        default=None,
        doc="URL of the uploaded marking guide document. Null for manually-filled guides.",
    )
    # Structured guide content: {sub_question_id: {sample_answer, marking_note}, ...}
    parsed_json: Mapped[dict | None] = mapped_column(
        JSONB,
        nullable=True,
        default=None,
        doc="Parsed guide content keyed by sub_question_id. Null until parsed.",
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="pending_preview",
        server_default="pending_preview",
        doc="pending_preview | active | archived",
    )

    def __repr__(self) -> str:
        return f"<MarkingGuide id={self.id!s} task={self.task_id!s} status={self.status!r}>"


class Submission(Base, TimestampMixin):
    """A student's submission for a Task.

    Students submit exactly one file per task.
    grading_status tracks the approval workflow:
    - ungraded:          submitted, no grading yet.
    - ai_graded:         autograder has produced ai_score entries in sub_question_grades.
    - approved:          teacher approved all ai_scores (ai_score copied → real_score).
    - manually_adjusted: teacher edited at least one sub_score directly.

    is_late is decided once at submission time and stored permanently.
    marking_guide_id records which guide version was active when grading last ran.
    """

    __tablename__ = "submissions"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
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
    # URL of the single student file submission.
    file_url: Mapped[str | None] = mapped_column(
        String(1000),
        nullable=True,
        default=None,
        doc="URL of the student's submitted file.",
    )
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # Flagged once at submission time. Never retroactively changed by toggling allow_late_submission.
    is_late: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
        doc="True if submitted_at > task.due_date at the moment of submission.",
    )
    grading_status: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="ungraded",
        server_default="ungraded",
        doc="ungraded | ai_graded | approved | manually_adjusted",
    )
    # Cached aggregate — refreshed whenever sub_question_grades change.
    total_score: Mapped[float | None] = mapped_column(Float, nullable=True, default=None)
    graded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, default=None
    )
    # Which MarkingGuide version was active when the last grading run completed.
    marking_guide_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("marking_guides.id", ondelete="SET NULL"),
        nullable=True,
        default=None,
        doc="The guide version that produced the current ai_score entries.",
    )

    def __repr__(self) -> str:
        return f"<Submission id={self.id!s} status={self.grading_status!r} late={self.is_late}>"


class SubQuestionGrade(Base, TimestampMixin):
    """Dual-score grade record for one sub-question within one submission.

    ai_score:   Produced by the autograder. Read-only after grading; refreshed only on explicit regrade.
    real_score: The official score visible to students.
                - Copied from ai_score when teacher approves (approve-ai-grades endpoint).
                - Set directly by teacher on manual override (grade endpoint).

    marking_guide_id tracks which guide version was used to produce the ai_score,
    for full grading provenance / audit trail.
    """

    __tablename__ = "sub_question_grades"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    submission_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("submissions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # Must reference a sub-question (parent_question_id IS NOT NULL) — enforced by service logic.
    question_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("questions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # The MarkingGuide version that produced ai_score.
    marking_guide_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("marking_guides.id", ondelete="SET NULL"),
        nullable=True,
        default=None,
        doc="Guide version used by the autograder to produce ai_score.",
    )
    ai_score: Mapped[float | None] = mapped_column(
        Float,
        nullable=True,
        default=None,
        doc="Score assigned by the autograder. Null until grading runs.",
    )
    real_score: Mapped[float | None] = mapped_column(
        Float,
        nullable=True,
        default=None,
        doc="Official score. Null until teacher approves or manually sets.",
    )
    feedback: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        default=None,
        doc="Per-sub-question feedback from grader or AI.",
    )

    def __repr__(self) -> str:
        return (
            f"<SubQuestionGrade id={self.id!s} "
            f"sub={self.question_id!s} ai={self.ai_score} real={self.real_score}>"
        )
