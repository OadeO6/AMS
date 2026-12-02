# src/app/api/v1/lecturer.py
"""
Lecturer endpoints — all protected routes for the lecturer role.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query, status, File, Form, UploadFile, Request
from fastapi.responses import JSONResponse, Response

from arq import ArqRedis
from app.core.arq_pool import get_arq_pool
from app.dependencies import AuthorizedLecturer, DBSession
from app.middleware.active_semester import require_active_semester
from app.middleware.auth import require_authorized_lecturer
from app.schemas.auth import MessageResponse
from app.schemas.announcement import AnnouncementCreate, AnnouncementResponse, AnnouncementUpdate, AnnouncementCreateResponse, AnnouncementListResponse
from app.schemas.gradebook import GradebookEntryResponse, GradebookListResponse, GradebookUpdateRequest
from app.schemas.material import MaterialCreate, MaterialUpdate, MaterialUploadResponse, MaterialUpdateResponse, MaterialIndexResponse, LecturerMaterialListResponse
from app.services.gemini_wrapper import GeminiClientWrapper
from app.config import settings

from app.schemas.session import (
    AttendanceMarkRequest, ClassSessionCreate, ClassSessionResponse, ClassSessionUpdate,
    SessionCreateResponse, SessionListResponse, AttendanceMarkResponse
)
from app.schemas.task import (
    AIGradingToggleRequest,
    GradeSubmissionRequest,
    ReplaceQuestionsRequest,
    ReplaceQuestionsResponse,
    QuestionDetailResponse,
    SubmissionResponse,
    SubmissionDetailResponse,
    TaskCreate,
    TaskResponse,
    TaskUpdate,
    TaskCreateResponse,
    TaskListResponse,
    TaskDetailResponse,
    TaskUpdateResponse,
    MarkingGuideResponse,
    AIGradingToggleResponse,
    SubmissionListResponse,
    GradeSubmissionResponse,
    ApproveAIGradesResponse,
    ApproveAIGradesRequest,
    PublishTaskResponse,
    GenerateQuestionsRequest,
    GenerateQuestionsResponse,
    MarkingGuideCreateRequest,
    MarkingGuideCreateResponse,
    MarkingGuideUpdateRequest,
    GenerateMarkingGuideRequest,
    GenerateMarkingGuideResponse,
    LateSubmissionToggleRequest,
    LateSubmissionToggleResponse,
    PublishedTaskInfo,
    RegradeRequest,
    RegradeResponse,
)
from app.schemas.course import (
    CourseOfferingResponse, CourseRegistrationStatusUpdate, LecturerCourseListResponse, LecturerCourseDetailResponse, CourseStudentListResponse
)
from app.schemas.analytics import LecturerCourseAnalytics, LecturerGlobalAnalytics
from app.services.lecturer import LecturerService
from app.services.analytics import AnalyticsService

router = APIRouter(
    prefix="/lecturer",
    tags=["lecturer"],
    dependencies=[require_authorized_lecturer()],
)

_NOT_IMPLEMENTED = JSONResponse(
    status_code=status.HTTP_501_NOT_IMPLEMENTED,
    content={"detail": "Not implemented in this phase."},
)


# ---------------------------------------------------------------------------
# Courses
# ---------------------------------------------------------------------------


@router.get("/courses", response_model=LecturerCourseListResponse)
async def list_offerings(
    current_user: AuthorizedLecturer,
    session: DBSession,
    is_active: bool | None = Query(None, description="Filter by active status"),
    semester_id: uuid.UUID | None = Query(None, description="Filter by semester ID"),
):
    return await LecturerService(session).list_course_response(current_user, is_active=is_active, semester_id=semester_id)


@router.get("/courses/{offering_id}", response_model=LecturerCourseDetailResponse)
async def get_course(offering_id: uuid.UUID, current_user: AuthorizedLecturer, session: DBSession):
    return await LecturerService(session).get_course_detail_response(current_user, offering_id)


# ---------------------------------------------------------------------------
# Students
# ---------------------------------------------------------------------------


@router.get("/courses/{offering_id}/students", response_model=CourseStudentListResponse)
async def list_students(
    offering_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
    status: str | None = Query(None, description="Filter by registration status"),
    search: str | None = Query(None, description="Search by name or matric number")
):
    return await LecturerService(session).list_student_response(current_user, offering_id, status=status, search=search)


@router.patch("/courses/{offering_id}/students/{student_id}/approve", response_model=MessageResponse)
async def approve_student(
    offering_id: uuid.UUID,
    student_id: uuid.UUID,
    payload: CourseRegistrationStatusUpdate,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    reg = await svc.update_student_registration_status(current_user, offering_id, student_id, status=payload.status)
    return MessageResponse(message="Student status updated")


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------


@router.get("/courses/{offering_id}/materials", response_model=LecturerMaterialListResponse)
async def list_materials(
    offering_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
    type: str | None = Query(None, description="Filter by material type"),
    visibility: str | None = Query(None, description="Filter by visibility"),
    search: str | None = Query(None, description="Search by material title"),
):
    svc = LecturerService(session)
    materials = await svc.list_materials(current_user, offering_id, type=type, visibility=visibility, search=search)
    from app.schemas.material import MaterialResponse
    return {"materials": [MaterialResponse.model_validate(m) for m in materials]}


@router.post(
    "/courses/{offering_id}/materials",
    response_model=MaterialUploadResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_active_semester)],
)
async def upload_material(
    current_user: AuthorizedLecturer,
    session: DBSession,
    offering_id: uuid.UUID,
    payload: MaterialCreate,
    arq: ArqRedis = Depends(get_arq_pool),
):
    svc = LecturerService(session)
    mat = await svc.create_material(current_user, offering_id, payload, arq)
    return MaterialUploadResponse(message="Uploaded successfully", material=mat)


@router.patch("/courses/{offering_id}/materials/{material_id}", response_model=MaterialUpdateResponse)
async def update_material(
    offering_id: uuid.UUID,
    material_id: uuid.UUID,
    payload: MaterialUpdate,
    current_user: AuthorizedLecturer,
    session: DBSession,
    arq: ArqRedis = Depends(get_arq_pool),
):
    svc = LecturerService(session)
    mat = await svc.update_material(current_user, offering_id, material_id, payload, arq)
    return MaterialUpdateResponse(message="Updated successfully", material=mat)


@router.delete(
    "/courses/{offering_id}/materials/{material_id}",
    response_model=MessageResponse,
    status_code=status.HTTP_200_OK
)
async def delete_material(
    request: Request,
    offering_id: uuid.UUID,
    material_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    rate_limiter = getattr(request.app.state, "tutor_rate_limiter", None)
    await svc.delete_material(current_user, offering_id, material_id, rate_limiter)
    return MessageResponse(message="Deleted successfully")


@router.post("/courses/{offering_id}/materials/{material_id}/index", response_model=MaterialIndexResponse)
async def index_material(
    offering_id: uuid.UUID,
    material_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
    arq: ArqRedis = Depends(get_arq_pool),
):
    svc = LecturerService(session)
    mat = await svc.index_material(current_user, offering_id, material_id, arq)
    return MaterialIndexResponse(message="Indexing job queued", material=mat)


@router.post("/courses/{offering_id}/materials/{material_id}/unindex", response_model=MaterialIndexResponse)
async def unindex_material(
    offering_id: uuid.UUID,
    material_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
    arq: ArqRedis = Depends(get_arq_pool),
):
    svc = LecturerService(session)
    mat = await svc.unindex_material(current_user, offering_id, material_id, arq)
    return MaterialIndexResponse(message="Un-indexing job queued", material=mat)


@router.get("/courses/{offering_id}/ai-status")
async def get_ai_status(
    offering_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    """Return AI tutor indexing status for a course — which materials are indexed, pending, or failed."""
    from sqlalchemy import select
    from app.models.tutor import CourseFileSearchStore, MaterialIndexStatus
    from app.models.material import Material

    # Verify lecturer owns this offering
    await LecturerService(session).get_course_detail_response(current_user, offering_id)

    # Get the file search store (if provisioned)
    store = await session.scalar(
        select(CourseFileSearchStore).where(CourseFileSearchStore.offering_id == offering_id)
    )

    # Get all materials for this offering
    materials_result = await session.execute(
        select(Material).where(Material.offering_id == offering_id).order_by(Material.created_at.desc())
    )
    materials = materials_result.scalars().all()

    # Get all index statuses for this offering
    statuses_result = await session.execute(
        select(MaterialIndexStatus).where(MaterialIndexStatus.offering_id == offering_id)
    )
    statuses = {s.material_id: s for s in statuses_result.scalars().all()}

    material_rows = []
    for mat in materials:
        idx = statuses.get(mat.id)
        eligible = mat.visibility in ("ai_only", "both")
        material_rows.append({
            "material_id": str(mat.id),
            "title": mat.title,
            "type": mat.type,
            "visibility": mat.visibility,
            "eligible_for_indexing": eligible,
            "indexed": mat.indexed or False,
            "status": idx.status if idx else ("not_indexed" if eligible else "not_eligible"),
            "last_indexed_at": idx.last_indexed_at.isoformat() if idx and idx.last_indexed_at else None,
            "error": idx.error if idx else None,
            "gemini_document_name": idx.gemini_document_name if idx else None,
        })

    return {
        "store_provisioned": store is not None,
        "gemini_store_name": store.gemini_store_name if store else None,
        "materials": material_rows,
    }


# ---------------------------------------------------------------------------
# Tasks
# ---------------------------------------------------------------------------


@router.post(
    "/courses/{offering_id}/tasks",
    response_model=TaskCreateResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_active_semester)],
)
async def create_task(
    offering_id: uuid.UUID,
    payload: TaskCreate,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    task = await svc.create_task(current_user, offering_id, payload)
    return TaskCreateResponse(message="Task created", task=TaskResponse.model_validate(task))


@router.get("/courses/{offering_id}/tasks", response_model=TaskListResponse)
async def list_tasks(
    offering_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
    status: str | None = Query(None, description="Filter by task status"),
    search: str | None = Query(None, description="Search by task title"),
):
    return await LecturerService(session).list_task_response(current_user, offering_id, status=status, search=search)


@router.get("/courses/{offering_id}/tasks/{task_id}", response_model=TaskDetailResponse)
async def get_task(
    offering_id: uuid.UUID, task_id: uuid.UUID, current_user: AuthorizedLecturer, session: DBSession
):
    return await LecturerService(session).get_task_detail_response(current_user, offering_id, task_id)


@router.patch("/courses/{offering_id}/tasks/{task_id}", response_model=TaskUpdateResponse)
async def update_task(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    payload: TaskUpdate,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    task = await svc.update_task(current_user, offering_id, task_id, payload)
    return TaskUpdateResponse(message="Task updated", task=TaskResponse.model_validate(task))


@router.delete("/courses/{offering_id}/tasks/{task_id}", response_model=MessageResponse, status_code=status.HTTP_200_OK)
async def delete_task(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    await svc.delete_task(current_user, offering_id, task_id)
    return MessageResponse(message="Task deleted")


@router.post("/courses/{offering_id}/tasks/{task_id}/publish", response_model=PublishTaskResponse)
async def publish_task(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    task = await svc.publish_task(current_user, offering_id, task_id)
    return PublishTaskResponse(
        message="Task published successfully",
        task=PublishedTaskInfo.model_validate(task)
    )


@router.patch("/courses/{offering_id}/tasks/{task_id}/ai-grading", response_model=AIGradingToggleResponse)
async def toggle_ai_grading(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    payload: AIGradingToggleRequest,
    current_user: AuthorizedLecturer,
    session: DBSession,
    arq: ArqRedis = Depends(get_arq_pool),
):
    svc = LecturerService(session)
    res = await svc.toggle_ai_grading(current_user, offering_id, task_id, payload.enabled, arq=arq)
    return AIGradingToggleResponse(message="AI Grading toggled", ai_grading=res.ai_grading)


@router.patch("/courses/{offering_id}/tasks/{task_id}/late-submission", response_model=LateSubmissionToggleResponse)
async def toggle_late_submission(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    payload: LateSubmissionToggleRequest,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    res = await svc.set_late_submission(current_user, offering_id, task_id, payload.allow)
    return LateSubmissionToggleResponse(message="Late submission toggled", allow_late_submission=res.allow_late_submission)


# ---------------------------------------------------------------------------
# Questions
# ---------------------------------------------------------------------------


@router.put(
    "/courses/{offering_id}/tasks/{task_id}/questions",
    response_model=ReplaceQuestionsResponse,
    status_code=status.HTTP_200_OK,
)
async def replace_questions(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    payload: ReplaceQuestionsRequest,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    questions = await svc.replace_questions(current_user, offering_id, task_id, payload)
    return ReplaceQuestionsResponse(
        message="Questions replaced successfully",
        questions=questions
    )


@router.get(
    "/courses/{offering_id}/tasks/{task_id}/questions",
    response_model=list[QuestionDetailResponse],
    status_code=status.HTTP_200_OK,
)
async def list_questions(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    return await svc.list_questions(current_user, offering_id, task_id)


@router.post(
    "/courses/{offering_id}/tasks/{task_id}/questions/generate",
    response_model=GenerateQuestionsResponse,
    status_code=status.HTTP_200_OK,
)
async def generate_questions(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    payload: GenerateQuestionsRequest,
    current_user: AuthorizedLecturer,
    request: Request,
    session: DBSession,
):
    if not settings.GEMINI_API_KEY:
        from app.exceptions import ServiceUnavailableError
        import structlog
        structlog.get_logger().warning("generate_questions called but GEMINI_API_KEY is not set")
        raise ServiceUnavailableError(detail="AI features require GEMINI_API_KEY")

    wrapper = GeminiClientWrapper(
        api_key=settings.GEMINI_API_KEY,
        model_id=settings.GEMINI_MODEL,
        rate_limiter=getattr(request.app.state, "tutor_rate_limiter", None),
    )
    svc = LecturerService(session, gemini_wrapper=wrapper)
    questions = await svc.generate_questions(current_user, offering_id, task_id, payload)
    return GenerateQuestionsResponse(questions=questions)


# ---------------------------------------------------------------------------
# Marking Guide
# ---------------------------------------------------------------------------


@router.post(
    "/courses/{offering_id}/tasks/{task_id}/marking-guide/generate",
    response_model=GenerateMarkingGuideResponse,
    status_code=status.HTTP_200_OK,
    summary="AI-generate a marking guide preview (not persisted)",
)
async def generate_marking_guide(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    payload: GenerateMarkingGuideRequest,
    current_user: AuthorizedLecturer,
    request: Request,
    session: DBSession,
):
    if not settings.GEMINI_API_KEY:
        from app.exceptions import ServiceUnavailableError
        raise ServiceUnavailableError(detail="AI features require GEMINI_API_KEY")

    wrapper = GeminiClientWrapper(
        api_key=settings.GEMINI_API_KEY,
        model_id=settings.GEMINI_MODEL,
        rate_limiter=getattr(request.app.state, "tutor_rate_limiter", None),
    )
    svc = LecturerService(session, gemini_wrapper=wrapper)
    questions = await svc.generate_marking_guide(current_user, offering_id, task_id, payload)
    return GenerateMarkingGuideResponse(questions=questions)


@router.post(
    "/courses/{offering_id}/tasks/{task_id}/marking-guide",
    response_model=MarkingGuideCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_marking_guide(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    payload: MarkingGuideCreateRequest,
    current_user: AuthorizedLecturer,
    session: DBSession,
    arq: ArqRedis = Depends(get_arq_pool),
):
    svc = LecturerService(session)
    guide = await svc.create_marking_guide(current_user, offering_id, task_id, payload, arq=arq)
    guide_response = MarkingGuideResponse.model_validate({
        "id": guide.id,
        "task_id": guide.task_id,
        "file_url": guide.file_url,
        "raw_text": guide.raw_text,
        "questions": guide.parsed_json or [],
        "created_at": guide.created_at,
    })
    return MarkingGuideCreateResponse(message="Marking guide created", marking_guide=guide_response)


@router.get(
    "/courses/{offering_id}/tasks/{task_id}/marking-guide",
    response_model=MarkingGuideResponse,
)
async def get_marking_guide(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    guide = await svc.get_marking_guide(current_user, offering_id, task_id)
    return MarkingGuideResponse.model_validate({
        "id": guide.id,
        "task_id": guide.task_id,
        "file_url": guide.file_url,
        "raw_text": guide.raw_text,
        "questions": guide.parsed_json or [],
        "created_at": guide.created_at,
    })


@router.get("/courses/{offering_id}/tasks/{task_id}/questions/export")
async def export_questions_doc(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
    template: str = Query("default_questions", description="Template to use for export"),
):
    svc = LecturerService(session)
    file_bytes = await svc.export_questions(current_user, offering_id, task_id, template_name=template)
    return Response(
        content=file_bytes,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": f"attachment; filename=questions_export_{task_id}.docx"},
    )


@router.get("/courses/{offering_id}/tasks/{task_id}/marking-guide/export")
async def export_marking_guide_doc(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
    template: str = Query("default_marking_guide", description="Template to use for export"),
):
    svc = LecturerService(session)
    file_bytes = await svc.export_marking_guide(current_user, offering_id, task_id, template_name=template)
    return Response(
        content=file_bytes,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": f"attachment; filename=marking_guide_export_{task_id}.docx"},
    )


@router.patch(
    "/courses/{offering_id}/tasks/{task_id}/marking-guide",
    response_model=MarkingGuideResponse,
)
async def update_marking_guide(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    payload: MarkingGuideUpdateRequest,
    current_user: AuthorizedLecturer,
    session: DBSession,
    arq: ArqRedis = Depends(get_arq_pool),
):
    svc = LecturerService(session)
    guide = await svc.update_marking_guide(current_user, offering_id, task_id, payload, arq=arq)
    return MarkingGuideResponse.model_validate({
        "id": guide.id,
        "task_id": guide.task_id,
        "file_url": guide.file_url,
        "raw_text": guide.raw_text,
        "questions": guide.parsed_json or [],
        "created_at": guide.created_at,
    })


@router.delete(
    "/courses/{offering_id}/tasks/{task_id}/marking-guide",
    response_model=MessageResponse,
)
async def delete_marking_guide(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    await svc.delete_marking_guide(current_user, offering_id, task_id)
    return MessageResponse(message="Marking guide deleted")


# ---------------------------------------------------------------------------
# Submissions
# ---------------------------------------------------------------------------


@router.get(
    "/courses/{offering_id}/tasks/{task_id}/submissions", response_model=SubmissionListResponse
)
async def list_submissions(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
    graded: bool | None = Query(None),
    is_late: bool | None = Query(None),
):
    return await LecturerService(session).list_submission_response(current_user, offering_id, task_id, graded=graded, is_late=is_late)


@router.get(
    "/courses/{offering_id}/tasks/{task_id}/submissions/{submission_id}",
    response_model=SubmissionDetailResponse,
)
async def get_submission(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    submission_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    return await svc.get_submission_detail(current_user, offering_id, task_id, submission_id)


@router.get(
    "/courses/{offering_id}/tasks/{task_id}/submissions/{submission_id}/download",
    status_code=status.HTTP_200_OK,
)
async def download_submission(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    submission_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    url = await svc.get_submission_download_url(current_user, offering_id, task_id, submission_id)
    return JSONResponse(status_code=status.HTTP_200_OK, content={"url": url})

@router.patch(
    "/courses/{offering_id}/tasks/{task_id}/submissions/{submission_id}/grade",
    response_model=GradeSubmissionResponse,
)
async def grade_submission(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    submission_id: uuid.UUID,
    payload: GradeSubmissionRequest,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    sub = await svc.grade_submission(current_user, offering_id, task_id, submission_id, payload)
    return GradeSubmissionResponse(message="Submission graded", submission=SubmissionResponse.model_validate(sub))


@router.post(
    "/courses/{offering_id}/tasks/{task_id}/submissions/approve-ai-grades", response_model=ApproveAIGradesResponse
)
async def approve_ai_grades(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    payload: ApproveAIGradesRequest,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    count = await svc.approve_ai_grades(current_user, offering_id, task_id, payload.submission_ids)
    return ApproveAIGradesResponse(message="AI Grades approved", approved=count)


@router.post(
    "/courses/{offering_id}/tasks/{task_id}/submissions/regrade", response_model=RegradeResponse
)
async def regrade_submissions(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    payload: RegradeRequest,
    current_user: AuthorizedLecturer,
    session: DBSession,
    arq: ArqRedis = Depends(get_arq_pool),
):
    from app.core.arq_pool import get_arq_pool as _get_arq_pool  # noqa: F401
    svc = LecturerService(session)
    count = await svc.regrade_submissions(current_user, offering_id, task_id, payload.submission_ids, arq=arq)
    return RegradeResponse(message=f"Queued {count} submissions for AI regrading", queued=count)


# ---------------------------------------------------------------------------
# Sessions
# ---------------------------------------------------------------------------


@router.post(
    "/courses/{offering_id}/sessions",
    response_model=SessionCreateResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_active_semester)],
)
async def create_session(
    offering_id: uuid.UUID,
    payload: ClassSessionCreate,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    sess = await svc.create_session(current_user, offering_id, payload)
    from app.schemas.session import SessionBasicResponse

    return SessionCreateResponse(
        message="Session created",
        session=SessionBasicResponse.model_validate(sess)
    )


@router.patch("/courses/{offering_id}/sessions/{session_id}", response_model=MessageResponse)
async def update_session(
    offering_id: uuid.UUID,
    session_id: uuid.UUID,
    payload: ClassSessionUpdate,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    sess = await svc.update_session(current_user, offering_id, session_id, payload)
    return MessageResponse(message="Session updated")


@router.delete("/courses/{offering_id}/sessions/{session_id}", response_model=MessageResponse, status_code=status.HTTP_200_OK)
async def delete_session(
    offering_id: uuid.UUID,
    session_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    await svc.delete_session(current_user, offering_id, session_id)
    return MessageResponse(message="Session deleted")


@router.get("/courses/{offering_id}/sessions", response_model=SessionListResponse)
async def list_sessions(
    offering_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
    status: str | None = Query(None, description="Filter by session status"),
    search: str | None = Query(None, description="Search by title or venue"),
):
    svc = LecturerService(session)
    sessions = await svc.list_sessions(current_user, offering_id, status=status, search=search)
    
    session_ids = [s.id for s in sessions]
    counts = {}
    if session_ids:
        from sqlalchemy import select, func
        from app.models.class_session import Attendance
        query = select(Attendance.session_id, func.count(Attendance.id)).where(
            Attendance.session_id.in_(session_ids),
            Attendance.status == "present"
        ).group_by(Attendance.session_id)
        res = await session.execute(query)
        counts = dict(res.all())
        
    items = []
    for s in sessions:
        items.append({
            "id": s.id,
            "title": s.title,
            "scheduled_at": s.scheduled_at,
            "venue": s.venue,
            "status": s.status,
            "attendance_count": counts.get(s.id, 0)
        })
        
    return {"sessions": items}


@router.get("/courses/{offering_id}/sessions/{session_id}", response_model=ClassSessionResponse)
async def get_session(
    offering_id: uuid.UUID,
    session_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    sess, attendance_records = await svc.get_session(current_user, offering_id, session_id)
    data = ClassSessionResponse.model_validate(sess)
    data.is_owner = sess.lecturer_id == current_user.id
    data.attendance = attendance_records
    return data


@router.post(
    "/courses/{offering_id}/sessions/{session_id}/attendance", response_model=AttendanceMarkResponse
)
async def mark_attendance(
    offering_id: uuid.UUID,
    session_id: uuid.UUID,
    payload: AttendanceMarkRequest,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    count = await svc.mark_attendance(current_user, offering_id, session_id, payload)
    return AttendanceMarkResponse(message="Attendance marked", marked=len(count) if isinstance(count, list) else count)


# ---------------------------------------------------------------------------
# Announcements
# ---------------------------------------------------------------------------


@router.post(
    "/courses/{offering_id}/announcements",
    response_model=AnnouncementCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_announcement(
    offering_id: uuid.UUID,
    payload: AnnouncementCreate,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    ann = await svc.create_announcement(current_user, offering_id, payload)
    return AnnouncementCreateResponse(message="Announcement created", announcement=ann)


@router.get("/courses/{offering_id}/announcements", response_model=AnnouncementListResponse)
async def list_announcements(
    offering_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
    pinned: bool = Query(False),
):
    return await LecturerService(session).list_announcement_response(current_user, offering_id, pinned_only=pinned)


@router.get(
    "/courses/{offering_id}/announcements/{announcement_id}", response_model=AnnouncementResponse
)
async def get_announcement(
    offering_id: uuid.UUID,
    announcement_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    return await svc.get_announcement(current_user, offering_id, announcement_id)


@router.patch(
    "/courses/{offering_id}/announcements/{announcement_id}", response_model=AnnouncementResponse
)
async def update_announcement(
    offering_id: uuid.UUID,
    announcement_id: uuid.UUID,
    payload: AnnouncementUpdate,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    return await svc.update_announcement(current_user, offering_id, announcement_id, payload)


@router.delete(
    "/courses/{offering_id}/announcements/{announcement_id}", response_model=MessageResponse, status_code=status.HTTP_200_OK
)
async def delete_announcement(
    offering_id: uuid.UUID,
    announcement_id: uuid.UUID,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    await svc.delete_announcement(current_user, offering_id, announcement_id)
    return MessageResponse(message="Announcement deleted")


# ---------------------------------------------------------------------------
# Gradebook
# ---------------------------------------------------------------------------


@router.get("/courses/{offering_id}/gradebook", response_model=GradebookListResponse)
async def get_gradebook(offering_id: uuid.UUID, current_user: AuthorizedLecturer, session: DBSession):
    svc = LecturerService(session)
    entries = await svc.get_gradebook(current_user, offering_id)
    return GradebookListResponse(students=entries)


@router.patch("/courses/{offering_id}/gradebook/{student_id}", response_model=GradebookEntryResponse)
async def update_gradebook_entry(
    offering_id: uuid.UUID,
    student_id: uuid.UUID,
    payload: GradebookUpdateRequest,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = LecturerService(session)
    return await svc.update_gradebook_entry(
        current_user,
        offering_id,
        student_id,
        manual_grade=payload.manual_grade,
        notes=payload.notes,
    )


# ---------------------------------------------------------------------------
# Analytics
# ---------------------------------------------------------------------------


@router.get("/analytics", response_model=LecturerGlobalAnalytics, status_code=status.HTTP_200_OK)
async def get_analytics(current_user: AuthorizedLecturer, session: DBSession):
    svc = AnalyticsService(session)
    return await svc.get_lecturer_global_metrics(current_user.id)


@router.get("/courses/{offering_id}/analytics", response_model=LecturerCourseAnalytics, status_code=status.HTTP_200_OK)
async def get_course_analytics(offering_id: uuid.UUID, _: AuthorizedLecturer, session: DBSession):
    svc = AnalyticsService(session)
    return await svc.get_lecturer_course_metrics(offering_id)



# ---------------------------------------------------------------------------
# Paper-to-digital imports (attendance registers & CA mark sheets)
# ---------------------------------------------------------------------------

from app.services.paper_import import (  # noqa: E402
    ImportPreviewResponse,
    MarkImportRequest,
    MarkImportResponse,
    PaperImportService,
)


def _paper_import_service(request: Request, session) -> PaperImportService:
    wrapper = None
    if settings.GEMINI_API_KEY:
        wrapper = GeminiClientWrapper(
            api_key=settings.GEMINI_API_KEY,
            model_id=settings.GEMINI_MODEL,
            rate_limiter=getattr(request.app.state, "tutor_rate_limiter", None),
        )
    return PaperImportService(session, wrapper)


@router.post(
    "/courses/{offering_id}/sessions/{session_id}/attendance/import/preview",
    response_model=ImportPreviewResponse,
    summary="Parse a paper sign-in register (CSV/Excel or scan/photo) and match it to the roster",
)
async def preview_attendance_import(
    offering_id: uuid.UUID,
    session_id: uuid.UUID,
    request: Request,
    current_user: AuthorizedLecturer,
    session: DBSession,
    file: UploadFile = File(...),
):
    data = await file.read()
    svc = _paper_import_service(request, session)
    return await svc.preview_attendance(current_user, offering_id, session_id, data, file.filename or "")


@router.post(
    "/courses/{offering_id}/tasks/{task_id}/marks/import/preview",
    response_model=ImportPreviewResponse,
    summary="Parse a paper CA mark sheet (CSV/Excel or scan/photo) and match it to the roster",
)
async def preview_marks_import(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    request: Request,
    current_user: AuthorizedLecturer,
    session: DBSession,
    file: UploadFile = File(...),
):
    data = await file.read()
    svc = _paper_import_service(request, session)
    return await svc.preview_marks(current_user, offering_id, task_id, data, file.filename or "")


@router.post(
    "/courses/{offering_id}/tasks/{task_id}/marks/import",
    response_model=MarkImportResponse,
    summary="Commit confirmed paper marks as lecturer-finalised task scores",
)
async def commit_marks_import(
    offering_id: uuid.UUID,
    task_id: uuid.UUID,
    payload: MarkImportRequest,
    current_user: AuthorizedLecturer,
    session: DBSession,
):
    svc = PaperImportService(session, None)
    count = await svc.commit_marks(current_user, offering_id, task_id, payload)
    return MarkImportResponse(message="Marks imported", imported=count)
