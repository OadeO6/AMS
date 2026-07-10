"""Task schemas — single source of truth for all question and marking guide shapes.

Design principles
-----------------
- **One base, many extensions.** SubQuestionBase and QuestionBase are the universal
  contracts. All other question-related schemas extend them rather than duplicating fields.
- **Marking guide mirrors question structure.** MarkingGuideSubQuestion extends
  SubQuestionBase (adds sample_answer + marking_note). MarkingGuideQuestion mirrors
  QuestionBase with its extended sub_questions list.
- **DB-aware variants add IDs only.** SubQuestionResponse / QuestionDetailResponse
  extend the base shapes purely to add the DB id. No field duplication.
- **number over UUID at the API boundary.** Human-readable integer numbers (1, 2, ...)
  are used at every API response level. UUIDs are present only where a caller needs
  to reference a specific record (e.g. create sub-question, grade a sub-question).
"""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field


# ---------------------------------------------------------------------------
# Enums
# ---------------------------------------------------------------------------


class TaskStatus(StrEnum):
    draft = "draft"
    published = "published"
    closed = "closed"


class GradingStatus(StrEnum):
    ungraded = "ungraded"
    ai_graded = "ai_graded"
    approved = "approved"
    manually_adjusted = "manually_adjusted"


# ---------------------------------------------------------------------------
# Question — universal base shapes (single source of truth)
# ---------------------------------------------------------------------------


class SubQuestionBase(BaseModel):
    """Universal sub-question shape.

    Used directly in AI generation previews, and extended by:
    - SubQuestionResponse  (adds DB id)
    - MarkingGuideSubQuestion (adds sample_answer + marking_note)
    """

    number: int    # 1-indexed within the parent question. "1.{number}" gives the display label.
    text: str
    score: float


class QuestionBase(BaseModel):
    """Universal main question shape — the single source of truth for question structure.

    Used directly in AI generation previews, and extended by:
    - QuestionDetailResponse  (adds DB id + task_id)
    - MarkingGuideQuestion    (overrides sub_questions with MarkingGuideSubQuestion list)
    """

    number: int    # 1-indexed within the task. "Q{number}" gives the display label.
    text: str
    score: float   # Sum of sub-question scores; service computes this.
    sub_questions: list[SubQuestionBase] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Question — DB-aware responses (base + DB identifiers)
# ---------------------------------------------------------------------------


class SubQuestionResponse(SubQuestionBase):
    """Sub-question with its DB id. Used in task detail views and grading contexts."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID


class QuestionDetailResponse(QuestionBase):
    """Main question with DB id and nested DB-aware sub-questions.
    Used in TaskDetailResponse for both lecturer and student views.
    """

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    task_id: uuid.UUID
    sub_questions: list[SubQuestionResponse] = Field(default_factory=list)  # type: ignore[assignment]


class QuestionResponse(BaseModel):
    """Flat question response returned after create / update.

    Does not include number (requires ordering knowledge) or nested sub_questions.
    Used only in QuestionCreateResponse / QuestionUpdateResponse.
    """

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    task_id: uuid.UUID
    parent_question_id: uuid.UUID | None
    text: str
    score: float


# ---------------------------------------------------------------------------
# Question — Create / Update requests
# ---------------------------------------------------------------------------


class QuestionCreate(BaseModel):
    """Create a question.

    Leave parent_question_id null to create a main question.
    Set parent_question_id to create a sub-question under an existing main question.
    """

    model_config = ConfigDict()

    text: str
    score: float = 0.0
    parent_question_id: uuid.UUID | None = None


class QuestionUpdate(BaseModel):
    model_config = ConfigDict()

    text: str | None = None
    score: float | None = None


class QuestionCreateResponse(BaseModel):
    message: str
    question: QuestionResponse


class QuestionUpdateResponse(BaseModel):
    message: str
    question: QuestionResponse


# ---------------------------------------------------------------------------
# Question — AI generation (preview only, uses QuestionBase directly)
# ---------------------------------------------------------------------------


class GenerateQuestionsRequest(BaseModel):
    """Exactly one of source_text or file_url must be provided."""

    model_config = ConfigDict()

    source_text: str | None = None
    file_url: str | None = None


class GenerateQuestionsResponse(BaseModel):
    """Preview-only generated questions. Not persisted until teacher explicitly saves.

    Uses QuestionBase directly — the shape is identical to what the persisted
    QuestionDetailResponse returns, except without DB ids. This means the frontend
    can render a preview using the same component as the real task detail.
    """

    questions: list[QuestionBase]


# ---------------------------------------------------------------------------
# Marking Guide — extends question base shapes (no duplication)
# ---------------------------------------------------------------------------


class MarkingGuideSubQuestion(SubQuestionBase):
    """Sub-question extended with marking rubric.

    Mirrors SubQuestionBase exactly — adds sample_answer and marking_note.
    The number, text, and score fields are the same as the task's sub-question.
    """

    sample_answer: str
    marking_note: str | None = None


class MarkingGuideQuestion(BaseModel):
    """Main question with marked sub-questions.

    Mirrors QuestionBase exactly — the sub_questions list holds
    MarkingGuideSubQuestion entries instead of SubQuestionBase.
    """

    number: int
    text: str
    score: float   # Sum of sub-question scores
    sub_questions: list[MarkingGuideSubQuestion] = Field(default_factory=list)


class MarkingGuideCreateRequest(BaseModel):
    """Create a marking guide.

    Two paths — at least one must be provided:
    - **Document path:** provide file_url or raw_text — AI parses it and returns structured questions.
    - **Manual path:** provide questions — teacher fills in marking rubric directly (no AI parsing).
    """

    model_config = ConfigDict()

    file_url: str | None = None
    raw_text: str | None = None
    questions: list[MarkingGuideQuestion] | None = None   # manual path


class MarkingGuideUpdateRequest(BaseModel):
    """Atomically replace the marking guide content.

    Provide the full updated questions array. Only sub-questions with sample_answer
    set will be meaningful — sub-questions without a sample_answer are allowed
    to represent questions still being filled in.
    """

    model_config = ConfigDict()

    questions: list[MarkingGuideQuestion]


class MarkingGuideResponse(BaseModel):
    """Full marking guide response.

    The `questions` field mirrors the task's question structure, with each
    sub-question extended with sample_answer and marking_note.
    """

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    task_id: uuid.UUID
    file_url: str | None
    raw_text: str | None
    questions: list[MarkingGuideQuestion]   # replaces the old dict-keyed parsed_json
    created_at: datetime


class MarkingGuideCreateResponse(BaseModel):
    message: str
    marking_guide: MarkingGuideResponse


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
    marking_guide_id: uuid.UUID | None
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
    marking_guide_id: uuid.UUID | None
    questions: list[QuestionDetailResponse]


class PublishTaskResponse(BaseModel):
    message: str
    task: PublishedTaskInfo


class PublishedTaskInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    status: TaskStatus
    published_at: datetime


# ---------------------------------------------------------------------------
# Toggles (AI Grading, Late Submission)
# ---------------------------------------------------------------------------


class LateSubmissionToggleRequest(BaseModel):
    model_config = ConfigDict()
    allow: bool


class LateSubmissionToggleResponse(BaseModel):
    message: str
    allow_late_submission: bool


class AIGradingToggleRequest(BaseModel):
    """Payload to enable/disable AI grading."""

    model_config = ConfigDict()
    enabled: bool


class AIGradingToggleResponse(BaseModel):
    message: str
    ai_grading: bool


# ---------------------------------------------------------------------------
# Submission / Grading
# ---------------------------------------------------------------------------


class SubQuestionGradeResponse(BaseModel):
    """Per-sub-question score breakdown in a submission detail.

    Uses the same number-based labelling as questions — "Q{q_num}.{sub_num}".
    """

    model_config = ConfigDict(from_attributes=True)

    sub: str       # Label e.g. "Q1.1" — computed by service from question ordering
    ai_score: float | None
    real_score: float | None
    max: float


class QuestionBreakdown(BaseModel):
    """Per-main-question breakdown in a submission detail."""

    question: str  # Label e.g. "Q1"
    total: float   # Sum of real_scores for this question's sub-questions
    max: float     # Sum of max scores for this question's sub-questions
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
    submission: SubmissionResponse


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


class SubmitTaskRequest(BaseModel):
    model_config = ConfigDict()
    file_url: str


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
