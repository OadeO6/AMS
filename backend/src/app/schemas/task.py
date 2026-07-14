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

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


# ---------------------------------------------------------------------------
# Enums
# ---------------------------------------------------------------------------


class TaskStatus(StrEnum):
    draft = "draft"
    published = "published"
    closed = "closed"


class GradingStatus(StrEnum):
    ungraded = "ungraded"
    pending_ai_grade = "pending_ai_grade"
    ai_graded = "ai_graded"
    approved = "approved"
    manually_adjusted = "manually_adjusted"


class TaskCreationMode(StrEnum):
    manual = "manual"
    from_document = "from_document"
    from_text = "from_text"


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




class SubQuestionWrite(BaseModel):
    """One sub-question in a replace payload."""
    number: int
    text: str
    score: float


class QuestionWrite(BaseModel):
    """One main question in a replace payload."""
    number: int
    text: str
    sub_questions: list[SubQuestionWrite] = Field(default_factory=list)


class ReplaceQuestionsRequest(BaseModel):
    """Atomically replace the full question set of a task."""
    model_config = ConfigDict()
    questions: list[QuestionWrite]


class ReplaceQuestionsResponse(BaseModel):
    message: str
    questions: list[QuestionDetailResponse]


# ---------------------------------------------------------------------------
# Question — AI generation (preview only, uses QuestionBase directly)
# ---------------------------------------------------------------------------


class GenerateQuestionsRequest(BaseModel):
    model_config = ConfigDict()

    creation_mode: TaskCreationMode = TaskCreationMode.from_document
    source_text: str | None = None
    file_url: str | None = None

    @model_validator(mode="after")
    def validate_mode(self) -> GenerateQuestionsRequest:
        if self.creation_mode == TaskCreationMode.from_document and not self.file_url:
            raise ValueError("file_url is required when creation_mode is from_document")
        if self.creation_mode == TaskCreationMode.from_text and not self.source_text:
            raise ValueError("source_text is required when creation_mode is from_text")
        return self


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
    """Save a marking guide to the task.

    Accepts a fully-structured questions list that matches the task's question numbers.
    Set `replace=True` to atomically replace an existing marking guide; the default
    (False) returns a 400 if the task already has a guide.
    """

    model_config = ConfigDict()

    questions: list[MarkingGuideQuestion]
    replace: bool = False


class GenerateMarkingGuideRequest(BaseModel):
    """Request to AI-generate a marking guide preview from a document or text.

    Exactly one of file_url or source_text must be provided.
    The original task questions are passed in automatically by the backend for
    cross-validation — the caller does not need to supply them.
    """

    model_config = ConfigDict()

    file_url: str | None = None
    source_text: str | None = None

    @model_validator(mode="after")
    def validate_source(self) -> GenerateMarkingGuideRequest:
        if not self.file_url and not self.source_text:
            raise ValueError("Either file_url or source_text must be provided.")
        return self


class GenerateMarkingGuideResponse(BaseModel):
    """Preview-only AI-generated marking guide. Not persisted until POST /marking-guide."""

    questions: list[MarkingGuideQuestion]


class MarkingGuideParseResult(BaseModel):
    """Result of AI parsing a marking guide document."""
    
    status: Literal["success", "error"] = Field(
        description="Must be 'success' if parsing is valid, or 'error' if validation fails."
    )
    error: str | None = Field(
        default=None, 
        description="If status is 'error', provide a detailed error message explaining exactly why it failed."
    )
    questions: list[MarkingGuideQuestion] = Field(default_factory=list)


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
    """

    model_config = ConfigDict()

    title: str
    description: str | None = None
    due_date: datetime | None = None
    allow_late_submission: bool = False
    session_id: uuid.UUID | None = None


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
    marking_guide_outdated: bool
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
    marking_guide_outdated: bool
    ai_grading: bool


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
    marking_guide_outdated: bool
    ai_grading: bool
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

    sub_question_id: uuid.UUID
    sub: str       # Label e.g. "Q1.1" — computed by service from question ordering
    ai_score: float | None
    real_score: float | None
    feedback: str | None = None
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
    file_url: str | None = None
    breakdown: list[QuestionBreakdown]


class SubmissionListItem(BaseModel):
    id: uuid.UUID
    student_id: uuid.UUID
    student_name: str
    submitted_at: datetime
    is_late: bool
    total_score: float | None = None
    grading_status: GradingStatus
    file_url: str | None = None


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
