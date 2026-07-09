from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


# ---------------------------------------------------------------------------
# Enums
# ---------------------------------------------------------------------------


class TaskStatus(StrEnum):
    draft = "draft"
    published = "published"
    closed = "closed"


class MarkingGuideStatus(StrEnum):
    pending_preview = "pending_preview"
    active = "active"
    archived = "archived"


class GradingStatus(StrEnum):
    ungraded = "ungraded"
    ai_graded = "ai_graded"
    approved = "approved"
    manually_adjusted = "manually_adjusted"


# ---------------------------------------------------------------------------
# Task
# ---------------------------------------------------------------------------


class TaskCreate(BaseModel):
    """Create a new task. Task is always created in 'draft' status.

    due_date is optional at creation — it can be added/updated while still draft,
    but it MUST be set before the task can be published.
    questions array can be empty; teacher builds questions via the question endpoints.
    """

    model_config = ConfigDict()

    title: str
    description: str | None = None
    due_date: datetime | None = None
    allow_late_submission: bool = False
    session_id: uuid.UUID | None = None
    questions: list[QuestionCreate] = Field(default_factory=list)


class TaskUpdate(BaseModel):
    """Update a task. Only usable while status = draft.

    allow_late_submission is the only field editable regardless of task status.
    """

    model_config = ConfigDict()

    title: str | None = None
    description: str | None = None
    due_date: datetime | None = None
    allow_late_submission: bool | None = None
    session_id: uuid.UUID | None = None


class TaskResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    offering_id: uuid.UUID
    title: str
    description: str | None
    due_date: datetime | None
    status: TaskStatus
    published_at: datetime | None
    allow_late_submission: bool
    ai_grading: bool
    active_marking_guide_id: uuid.UUID | None
    created_at: datetime


class TaskCreateResponse(BaseModel):
    message: str
    task: TaskResponse


class TaskUpdateResponse(BaseModel):
    message: str
    task: TaskResponse


class TaskListItem(BaseModel):
    id: uuid.UUID
    title: str
    due_date: datetime | None
    status: TaskStatus
    question_count: int
    total_score: float
    allow_late_submission: bool


class TaskListResponse(BaseModel):
    tasks: list[TaskListItem]


class TaskDetailResponse(BaseModel):
    """Full task detail — questions nested with sub_questions."""

    id: uuid.UUID
    title: str
    description: str | None
    due_date: datetime | None
    status: TaskStatus
    allow_late_submission: bool
    total_score: float
    active_marking_guide_id: uuid.UUID | None
    questions: list[QuestionDetailResponse]


class PublishTaskResponse(BaseModel):
    message: str
    task: PublishedTaskInfo


class PublishedTaskInfo(BaseModel):
    id: uuid.UUID
    status: TaskStatus
    published_at: datetime


# ---------------------------------------------------------------------------
# AI Grading toggle
# ---------------------------------------------------------------------------


class AIGradingToggleRequest(BaseModel):
    """Payload to enable/disable AI grading."""

    model_config = ConfigDict()
    enabled: bool


class AIGradingToggleResponse(BaseModel):
    message: str
    ai_grading: bool


# ---------------------------------------------------------------------------
# Question
# ---------------------------------------------------------------------------


class QuestionCreate(BaseModel):
    """Create a question (main or sub).

    Set parent_question_id to create a sub-question under an existing main question.
    Leave null to create a main question (label shown as Q1, Q2, ...).
    """

    model_config = ConfigDict()

    text: str
    score: float = 0.0
    parent_question_id: uuid.UUID | None = None


class QuestionUpdate(BaseModel):
    model_config = ConfigDict()

    text: str | None = None
    score: float | None = None


class QuestionResponse(BaseModel):
    """Flat question response — used in simple contexts."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    task_id: uuid.UUID
    parent_question_id: uuid.UUID | None
    text: str
    score: float


class SubQuestionResponse(BaseModel):
    """Nested sub-question within a main question detail response."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    parent_question_id: uuid.UUID
    text: str
    score: float


class QuestionDetailResponse(BaseModel):
    """Main question with its sub-questions nested. Used in TaskDetailResponse."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    task_id: uuid.UUID
    parent_question_id: None  # Always null for main questions in this shape
    text: str
    score: float  # Derived: sum of sub-question scores; service computes this
    sub_questions: list[SubQuestionResponse] = Field(default_factory=list)


class QuestionCreateResponse(BaseModel):
    message: str
    question: QuestionResponse


class QuestionUpdateResponse(BaseModel):
    message: str
    question: QuestionResponse


# ---------------------------------------------------------------------------
# Question AI Generation (preview only, not persisted)
# ---------------------------------------------------------------------------


class GenerateQuestionsRequest(BaseModel):
    """Exactly one of source_text or file_url must be provided."""

    model_config = ConfigDict()

    source_text: str | None = None
    file_url: str | None = None


class GeneratedSubQuestion(BaseModel):
    text: str
    score: float = 0.0


class GeneratedQuestion(BaseModel):
    text: str
    score: float = 0.0
    sub_questions: list[GeneratedSubQuestion] = Field(default_factory=list)


class GenerateQuestionsResponse(BaseModel):
    """Preview-only generated questions. Not persisted until teacher explicitly saves."""

    questions: list[GeneratedQuestion]


# ---------------------------------------------------------------------------
# Marking Guide
# ---------------------------------------------------------------------------


class MarkingGuideSubAnswer(BaseModel):
    sub_question_id: uuid.UUID
    sample_answer: str
    marking_note: str | None = None


class MarkingGuideCreateRequest(BaseModel):
    """Create a new marking guide version.

    Upload path:  provide file_url only (system parses it).
    Manual path:  provide sub_answers only (teacher fills per sub-question).
    Exactly one of the two must be present — enforced by service logic.
    """

    model_config = ConfigDict()

    file_url: str | None = None
    sub_answers: list[MarkingGuideSubAnswer] | None = None


class MarkingGuideResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    task_id: uuid.UUID
    file_url: str | None
    parsed_json: dict[str, Any] | None
    status: MarkingGuideStatus
    created_at: datetime


class MarkingGuideCreateResponse(BaseModel):
    message: str
    marking_guide: MarkingGuideResponse


class MarkingGuideListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    status: MarkingGuideStatus
    created_at: datetime


class MarkingGuideListResponse(BaseModel):
    marking_guides: list[MarkingGuideListItem]


class ActivateMarkingGuideResponse(BaseModel):
    message: str
    marking_guide: MarkingGuideListItem


# ---------------------------------------------------------------------------
# Submission / Grading
# ---------------------------------------------------------------------------


class SubQuestionGradeResponse(BaseModel):
    """Per-sub-question score breakdown in a submission detail."""

    model_config = ConfigDict(from_attributes=True)

    sub: str  # Label e.g. "1.1" — computed by service from question ordering
    ai_score: float | None
    real_score: float | None
    max: float


class QuestionBreakdown(BaseModel):
    """Per-main-question breakdown in a submission detail."""

    question: str  # Label e.g. "Q1"
    total: float   # Sum of real_scores for this question's sub-questions
    max: float     # Sum of max scores (question scores) for this question's sub-questions
    sub_scores: list[SubQuestionGradeResponse]


class SubmissionResponse(BaseModel):
    """Basic submission info — used in list context and simple responses."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    task_id: uuid.UUID
    student_id: uuid.UUID
    submitted_at: datetime
    is_late: bool
    grading_status: GradingStatus
    marking_guide_id: uuid.UUID | None
    total_score: float | None
    graded_at: datetime | None


class SubmissionDetailResponse(BaseModel):
    """Full submission detail with per-sub-question breakdown. Used in get-submission."""

    id: uuid.UUID
    task_id: uuid.UUID
    student_id: uuid.UUID
    submitted_at: datetime
    is_late: bool
    grading_status: GradingStatus
    marking_guide_id: uuid.UUID | None
    total_score: float | None
    max_score: float | None
    graded_at: datetime | None
    breakdown: list[QuestionBreakdown]


class SubmissionListItem(BaseModel):
    id: uuid.UUID
    student_id: uuid.UUID
    student_name: str
    submitted_at: datetime
    is_late: bool
    total_score: float | None = None
    grading_status: GradingStatus


class SubmissionListResponse(BaseModel):
    submissions: list[SubmissionListItem]


# ---------------------------------------------------------------------------
# Grade / Approve
# ---------------------------------------------------------------------------


class GradeItem(BaseModel):
    """Manual grade override for one sub-question."""

    sub_question_id: uuid.UUID
    real_score: float
    feedback: str | None = None


class GradeSubmissionRequest(BaseModel):
    """Manual grade override — targets sub-questions, writes to real_score.

    Using this endpoint on any sub-question sets the submission's
    grading_status to 'manually_adjusted'.
    """

    model_config = ConfigDict()

    grades: list[GradeItem]


class GradeSubmissionResponse(BaseModel):
    message: str
    submission: SubmissionDetailResponse


class ApproveAIGradesRequest(BaseModel):
    """Bulk approve: copies ai_score → real_score for all sub-questions
    across the given submissions. Sets grading_status = 'approved' on each.
    """

    submission_ids: list[uuid.UUID]


class ApproveAIGradesResponse(BaseModel):
    message: str
    approved: int


# ---------------------------------------------------------------------------
# Regrade
# ---------------------------------------------------------------------------


class RegradeRequest(BaseModel):
    """Explicit teacher-triggered regrade against the currently active guide."""

    submission_ids: list[uuid.UUID]


class RegradeResponse(BaseModel):
    message: str
    queued: int


# ---------------------------------------------------------------------------
# Student-facing task schemas
# ---------------------------------------------------------------------------


class StudentTaskListItem(BaseModel):
    id: uuid.UUID
    title: str
    due_date: datetime | None
    max_score: float
    submission_status: str
    score: float | None = None


class StudentTaskListResponse(BaseModel):
    tasks: list[StudentTaskListItem]


# ---------------------------------------------------------------------------
# Student submit
# ---------------------------------------------------------------------------


class SubmitTaskResponse(BaseModel):
    message: str
    submission: SubmissionResponse


# ---------------------------------------------------------------------------
# Student grades
# ---------------------------------------------------------------------------


class StudentGradeItem(BaseModel):
    task_id: uuid.UUID
    task_title: str
    score: float | None
    max_score: float
    graded_at: datetime | None
    feedback: str | None


class StudentGradeListResponse(BaseModel):
    grades: list[StudentGradeItem]
    summary: dict
