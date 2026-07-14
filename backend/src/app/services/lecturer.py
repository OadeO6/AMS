"""Business logic for Lecturer-facing operations.

Enforces:
- Offering access: lecturer must be assigned to the offering (offering.lecturer_id == lecturer.id)
- Session ownership: only the creating lecturer may edit/cancel/mark attendance
- Material indexing: students_only materials cannot be indexed
- AI grading: requires marking_guide_url to be set first
"""

from __future__ import annotations

import uuid
import io
import os
from collections.abc import Sequence

from datetime import datetime, UTC

from arq import ArqRedis
from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import ForbiddenError, NotFoundError, ValidationError
from app.models.announcement import Announcement
from app.models.class_session import Attendance, ClassSession
from app.models.course import CourseOffering
from app.models.gradebook import GradebookEntry
from app.models.material import Material
from app.models.task import MarkingGuide, Question, Submission, Task
from app.models.user import User
from app.repositories.announcement import AnnouncementRepository
from app.repositories.course import CourseRepository
from app.repositories.course import CourseOfferingRepository, CourseRegistrationRepository, OfferingLecturerRepository
from app.repositories.department import DepartmentRepository
from app.repositories.gradebook import GradebookRepository
from app.repositories.material import MaterialRepository
from app.repositories.session import AttendanceRepository, ClassSessionRepository
from app.repositories.task import (
    MarkingGuideRepository,
    QuestionRepository,
    SubQuestionGradeRepository,
    SubmissionRepository,
    TaskRepository,
)
from app.repositories.user import UserRepository
from app.schemas.announcement import AnnouncementCreate, AnnouncementUpdate
from app.schemas.material import MaterialCreate, MaterialUpdate
from app.schemas.session import AttendanceMarkRequest, ClassSessionCreate, ClassSessionUpdate
from app.schemas.task import (
    GradeSubmissionRequest,
    ReplaceQuestionsRequest,
    TaskCreate,
    TaskUpdate,
    MarkingGuideCreateRequest,
    MarkingGuideUpdateRequest,
    GenerateMarkingGuideRequest,
)
from app.services.storage import storage_service
from app.services.task_ai import TaskAIService
from app.services.gemini_wrapper import GeminiClientWrapper


class LecturerService:
    """Orchestrates all lecturer domain logic."""

    def __init__(self, session: AsyncSession, gemini_wrapper: GeminiClientWrapper | None = None) -> None:
        self._session = session
        self._wrapper = gemini_wrapper
        self.offering_repo = CourseOfferingRepository(session)
        self.offering_lecturer_repo = OfferingLecturerRepository(session)
        self.course_repo = CourseRepository(session)
        self.department_repo = DepartmentRepository(session)
        self.registration_repo = CourseRegistrationRepository(session)
        self.material_repo = MaterialRepository(session)
        self.session_repo = ClassSessionRepository(session)
        self.attendance_repo = AttendanceRepository(session)
        self.announcement_repo = AnnouncementRepository(session)
        self.task_repo = TaskRepository(session)
        self.question_repo = QuestionRepository(session)
        self.submission_repo = SubmissionRepository(session)
        self.marking_guide_repo = MarkingGuideRepository(session)
        self.sub_question_grade_repo = SubQuestionGradeRepository(session)
        self.gradebook_repo = GradebookRepository(session)
        self.user_repo = UserRepository(session)

    # -----------------------------------------------------------------------
    # Guard helpers & Utilities
    # -----------------------------------------------------------------------

    def _get_task_ai(self) -> TaskAIService:
        if not self._wrapper:
            from app.exceptions import ServiceUnavailableError
            raise ServiceUnavailableError("AI features require GEMINI_API_KEY to be configured.")
        return TaskAIService(db=self._session, wrapper=self._wrapper)

    async def get_assigned_offering(self, lecturer: User, offering_id: uuid.UUID) -> CourseOffering:
        """Return offering only if this lecturer is assigned to it via the junction table."""
        offering = await self.offering_repo.get_by_id(offering_id)
        if not offering:
            raise NotFoundError("Course offering not found")
        row = await self.offering_lecturer_repo.get_by_offering_and_lecturer(
            offering_id, lecturer.id
        )
        if not row:
            raise ForbiddenError("You are not assigned to this offering")
        return offering

    async def get_owned_session(self, lecturer: User, session_id: uuid.UUID) -> ClassSession:
        """Return session only if this lecturer owns it."""
        sess = await self.session_repo.get_by_id(session_id)
        if not sess:
            raise NotFoundError("Class session not found")
        if sess.lecturer_id != lecturer.id:
            raise ForbiddenError("You do not own this session")
        return sess

    # -----------------------------------------------------------------------
    # Courses
    # -----------------------------------------------------------------------

    async def list_courses(
        self, lecturer: User, is_active: bool | None = None, semester_id: uuid.UUID | None = None
    ) -> Sequence[CourseOffering]:
        """List all offerings the lecturer is assigned to (via junction table)."""
        from app.repositories.academic import SemesterRepository
        from app.models.course import OfferingLecturer

        sem_repo = SemesterRepository(self._session)
        # By default filter by active semester unless semester_id is explicitly provided
        target_semester_id = semester_id
        if target_semester_id is None:
            active_semester = await sem_repo.get_active_semester()
            if not active_semester:
                return []
            target_semester_id = active_semester.id

        from sqlalchemy import select
        from app.models.course import CourseOffering as CO

        query = select(CO).join(OfferingLecturer, OfferingLecturer.offering_id == CO.id).where(
            OfferingLecturer.lecturer_id == lecturer.id,
            CO.semester_id == target_semester_id,
        )
        if is_active is not None:
            query = query.where(CO.is_active == is_active)
            
        # Join via OfferingLecturer
        result = await self._session.scalars(query)
        return result.all()

    async def list_course_response(
        self, lecturer: User, is_active: bool | None = None, semester_id: uuid.UUID | None = None
    ) -> dict:
        """Return enriched course list response for lecturer routes."""
        offerings = await self.list_courses(lecturer, is_active=is_active, semester_id=semester_id)
        items = []
        for offering in offerings:
            course = await self.course_repo.get_by_id(offering.course_id)
            department = await self.department_repo.get_by_id(course.department_id) if course else None
            registrations = await self.registration_repo.list_by_offering(offering.id)
            lecturers = []
            for assignment in offering.lecturers:
                assigned = assignment.lecturer
                if assigned:
                    lecturers.append({
                        "id": assigned.id,
                        "name": f"{assigned.first_name} {assigned.last_name}",
                    })

            items.append({
                "id": offering.id,
                "title": course.title if course else "Unknown",
                "code": course.code if course else "Unknown",
                "level": 0,
                "department": department.name if department else None,
                "total_students": len([reg for reg in registrations if reg.status == "approved"]),
                "is_active": offering.is_active,
                "lecturers": lecturers,
            })

        return {
            "courses": items,
            "pagination": {"page": 1, "limit": len(items) if items else 20, "total": len(items)},
        }

    async def get_course(self, lecturer: User, offering_id: uuid.UUID) -> CourseOffering:
        return await self.get_assigned_offering(lecturer, offering_id)

    async def get_course_detail_response(self, lecturer: User, offering_id: uuid.UUID) -> dict:
        """Return enriched course detail response for lecturer routes."""
        offering = await self.get_course(lecturer, offering_id)
        course = await self.course_repo.get_by_id(offering.course_id)
        department = await self.department_repo.get_by_id(course.department_id) if course else None
        registrations = await self.registration_repo.list_by_offering(offering.id)
        sessions = await self.session_repo.list_by_offering(offering.id)
        tasks = await self.task_repo.list_by_offering(offering.id)
        lecturers = []
        for assignment in offering.lecturers:
            assigned = assignment.lecturer
            if assigned:
                lecturers.append({
                    "id": assigned.id,
                    "name": f"{assigned.first_name} {assigned.last_name}",
                })

        return {
            "id": offering.id,
            "title": course.title if course else "Unknown",
            "code": course.code if course else "Unknown",
            "level": 0,
            "lecturers": lecturers,
            "description": course.description if course else None,
            "department": department.name if department else None,
            "total_students": len([reg for reg in registrations if reg.status == "approved"]),
            "sessions": len(sessions),
            "tasks_count": len(tasks),
        }

    # -----------------------------------------------------------------------
    # Students
    # -----------------------------------------------------------------------

    async def list_students(
        self, lecturer: User, offering_id: uuid.UUID, status: str | None = None, search: str | None = None
    ):
        await self.get_assigned_offering(lecturer, offering_id)
        return await self.registration_repo.list_by_offering(offering_id, status=status, search=search)

    async def list_student_response(
        self, lecturer: User, offering_id: uuid.UUID, status: str | None = None, search: str | None = None
    ) -> dict:
        """Return lecturer-facing student list response."""
        registrations = await self.list_students(lecturer, offering_id, status=status, search=search)
        return {
            "students": [
                {
                    "id": registration.student.id,
                    "first_name": registration.student.first_name,
                    "last_name": registration.student.last_name,
                    "email": registration.student.email,
                    "matric_num": registration.student.matric_num,
                    "registration_status": registration.status,
                }
                for registration in registrations
            ]
        }

    async def update_student_registration_status(self, lecturer: User, offering_id: uuid.UUID, student_id: uuid.UUID, status: str):
        await self.get_assigned_offering(lecturer, offering_id)
        reg = await self.registration_repo.get_by_student_and_offering(student_id, offering_id)
        if not reg:
            raise NotFoundError("Student is not registered for this offering")
        return await self.registration_repo.update(reg, status=status)

    # -----------------------------------------------------------------------
    # Materials
    # -----------------------------------------------------------------------

    async def list_materials(
        self, lecturer: User, offering_id: uuid.UUID, type: str | None = None, visibility: str | None = None, search: str | None = None
    ) -> Sequence[Material]:
        return await self.material_repo.list_by_offering(offering_id, type=type, visibility=visibility, search=search)

    async def create_material(
        self, lecturer: User, offering_id: uuid.UUID, payload: MaterialCreate, arq: ArqRedis
    ) -> Material:
        await self.get_assigned_offering(lecturer, offering_id)
        mat = await self.material_repo.create(
            offering_id=offering_id,
            uploaded_by=lecturer.id,
            title=payload.title,
            type=payload.type.value,
            file_url=payload.file_url,
            visibility=payload.visibility.value,
        )
        if mat.visibility in ("ai_only", "both"):
            await arq.enqueue_job("ingest_material_task", material_id=str(mat.id))
        return mat

    async def update_material(
        self,
        lecturer: User,
        offering_id: uuid.UUID,
        material_id: uuid.UUID,
        payload: MaterialUpdate,
        arq: ArqRedis,
    ) -> Material:
        from app.models.tutor import MaterialIndexStatus
        from sqlalchemy import select
        
        await self.get_assigned_offering(lecturer, offering_id)
        material = await self.material_repo.get_by_id(material_id)
        if not material or material.offering_id != offering_id:
            raise NotFoundError("Material not found")
            
        old_visibility = material.visibility
        old_file_url = material.file_url
            
        updates = payload.model_dump(exclude_none=True)
        if "visibility" in updates:
            updates["visibility"] = updates["visibility"].value
            
        mat = await self.material_repo.update(material, **updates)
        
        # D3 Trigger: Re-index if visibility changed (to something indexable) or file changed
        needs_reindex = False
        new_vis = mat.visibility
        if new_vis in ("ai_only", "both"):
            if old_visibility not in ("ai_only", "both"):
                needs_reindex = True
            elif "file_url" in updates and updates["file_url"] != old_file_url:
                needs_reindex = True

        if needs_reindex:
            # Mark status as stale_needs_reindex
            status_res = await self._session.execute(
                select(MaterialIndexStatus).where(MaterialIndexStatus.material_id == material.id)
            )
            status_record = status_res.scalar_one_or_none()
            if status_record:
                status_record.status = "stale_needs_reindex"
                self._session.add(status_record)
                await self._session.flush()
                
            await arq.enqueue_job("ingest_material_task", material_id=str(mat.id))
            
        return mat

    async def delete_material(
        self,
        lecturer: User,
        offering_id: uuid.UUID,
        material_id: uuid.UUID,
        rate_limiter: "GeminiRateLimiter",
    ) -> None:
        from app.models.tutor import MaterialIndexStatus
        from app.services.gemini_wrapper import GeminiClientWrapper
        from app.config import settings
        from sqlalchemy import select
        import structlog
        
        logger = structlog.get_logger()
        
        await self.get_assigned_offering(lecturer, offering_id)
        material = await self.material_repo.get_by_id(material_id)
        if not material or material.offering_id != offering_id:
            raise NotFoundError("Material not found")
            
        # Clean up Gemini remote document if it exists before cascading DB deletion
        status_res = await self._session.execute(
            select(MaterialIndexStatus).where(MaterialIndexStatus.material_id == material_id)
        )
        status_record = status_res.scalar_one_or_none()
        
        if status_record and status_record.gemini_document_name:
            wrapper = GeminiClientWrapper(
                api_key=settings.GEMINI_API_KEY, 
                model_id=settings.GEMINI_MODEL,
                rate_limiter=rate_limiter
            )
            try:
                await wrapper.delete_file(
                    self._session,
                    file_name=status_record.gemini_document_name,
                    call_type="cleanup",
                )
                logger.info(
                    "Cleaned up remote Gemini document on material deletion",
                    material_id=str(material_id),
                    gemini_document_name=status_record.gemini_document_name,
                )
            except Exception as e:
                # Deliberate decision: Do not block material deletion on remote cleanup failure.
                logger.warning(
                    "Failed to clean up Gemini document during material deletion",
                    material_id=str(material_id),
                    gemini_document_name=status_record.gemini_document_name,
                    error=str(e),
                    exc_info=True,
                )
                
        await self.material_repo.delete(material)

    async def index_material(
        self, lecturer: User, offering_id: uuid.UUID, material_id: uuid.UUID, arq: ArqRedis
    ) -> Material:
        from app.models.tutor import MaterialIndexStatus
        from sqlalchemy import select

        await self.get_assigned_offering(lecturer, offering_id)
        material = await self.material_repo.get_by_id(material_id)
        if not material or material.offering_id != offering_id:
            raise NotFoundError("Material not found")
        if material.visibility == "students_only":
            raise ValidationError("Cannot index a students-only material")
            
        status_res = await self._session.execute(
            select(MaterialIndexStatus).where(MaterialIndexStatus.material_id == material.id)
        )
        status_record = status_res.scalar_one_or_none()
        
        if status_record:
            if status_record.status in ("pending", "unindexing"):
                raise ValidationError("Material is currently being processed by a background worker.")
            status_record.status = "pending"
            self._session.add(status_record)
        else:
            status_record = MaterialIndexStatus(
                material_id=material.id,
                offering_id=material.offering_id,
                source_url=material.file_url,
                status="pending"
            )
            self._session.add(status_record)
            
        await self._session.flush()
        await arq.enqueue_job("ingest_material_task", material_id=str(material.id))
        
        return material

    async def unindex_material(
        self, lecturer: User, offering_id: uuid.UUID, material_id: uuid.UUID, arq: ArqRedis
    ) -> Material:
        from app.models.tutor import MaterialIndexStatus
        from sqlalchemy import select

        await self.get_assigned_offering(lecturer, offering_id)
        material = await self.material_repo.get_by_id(material_id)
        if not material or material.offering_id != offering_id:
            raise NotFoundError("Material not found")
            
        status_res = await self._session.execute(
            select(MaterialIndexStatus).where(MaterialIndexStatus.material_id == material.id)
        )
        status_record = status_res.scalar_one_or_none()
        
        if not status_record or not status_record.gemini_document_name:
            raise ValidationError("Material is not indexed in Gemini.")
            
        if status_record.status in ("pending", "unindexing"):
            raise ValidationError("Material is currently being processed by a background worker.")
            
        status_record.status = "unindexing"
        self._session.add(status_record)
        await self._session.flush()
        
        await arq.enqueue_job("unindex_material_task", material_id=str(material.id))
        
        return material

    # -----------------------------------------------------------------------
    # Class Sessions
    # -----------------------------------------------------------------------

    async def create_session(
        self, lecturer: User, offering_id: uuid.UUID, payload: ClassSessionCreate
    ) -> ClassSession:
        await self.get_assigned_offering(lecturer, offering_id)
        return await self.session_repo.create(
            offering_id=offering_id,
            lecturer_id=lecturer.id,
            title=payload.title,
            scheduled_at=payload.scheduled_at,
            venue=payload.venue,
            notes=payload.notes,
            status="upcoming",
        )

    async def update_session(
        self,
        lecturer: User,
        offering_id: uuid.UUID,
        session_id: uuid.UUID,
        payload: ClassSessionUpdate,
    ) -> ClassSession:
        await self.get_assigned_offering(lecturer, offering_id)
        sess = await self.get_owned_session(lecturer, session_id)
        updates = payload.model_dump(exclude_none=True)
        if "status" in updates:
            updates["status"] = updates["status"].value
        return await self.session_repo.update(sess, **updates)

    async def delete_session(
        self, lecturer: User, offering_id: uuid.UUID, session_id: uuid.UUID
    ) -> None:
        await self.get_assigned_offering(lecturer, offering_id)
        sess = await self.get_owned_session(lecturer, session_id)
        await self.session_repo.delete(sess)

    async def list_sessions(
        self, lecturer: User, offering_id: uuid.UUID, status: str | None = None, search: str | None = None
    ) -> Sequence[ClassSession]:
        await self.get_assigned_offering(lecturer, offering_id)
        return await self.session_repo.list_by_offering(offering_id, status=status, search=search)

    async def get_session(
        self, lecturer: User, offering_id: uuid.UUID, session_id: uuid.UUID
    ) -> tuple[ClassSession, list[dict]]:
        await self.get_assigned_offering(lecturer, offering_id)
        sess = await self.session_repo.get_by_id(session_id)
        if not sess or sess.offering_id != offering_id:
            raise NotFoundError("Session not found")
            
        records = await self.attendance_repo.list_by_session(session_id)
        from app.repositories.user import UserRepository
        u_repo = UserRepository(self._session)
        enriched = []
        for att in records:
            student = await u_repo.get_by_id(att.student_id)
            name = f"{student.first_name} {student.last_name}" if student else "Unknown"
            enriched.append({
                "id": att.id,
                "session_id": att.session_id,
                "student_id": att.student_id,
                "name": name,
                "status": att.status,
                "marked_at": att.marked_at
            })
            
        return sess, enriched

    async def mark_attendance(
        self,
        lecturer: User,
        offering_id: uuid.UUID,
        session_id: uuid.UUID,
        payload: AttendanceMarkRequest,
    ) -> Sequence[Attendance]:
        await self.get_assigned_offering(lecturer, offering_id)
        sess = await self.get_owned_session(lecturer, session_id)
        results = []
        for record in payload.records:
            att = await self.attendance_repo.upsert_attendance(
                session_id=session_id,
                student_id=record.student_id,
                status=record.status.value,
                marked_by=lecturer.id,
            )
            results.append(att)
            
        if sess.status == "upcoming":
            await self.session_repo.update(sess, status="completed")
            
        return results

    # -----------------------------------------------------------------------
    # Announcements
    # -----------------------------------------------------------------------

    async def create_announcement(
        self, lecturer: User, offering_id: uuid.UUID, payload: AnnouncementCreate
    ) -> Announcement:
        await self.get_assigned_offering(lecturer, offering_id)
        return await self.announcement_repo.create(
            offering_id=offering_id,
            lecturer_id=lecturer.id,
            title=payload.title,
            body=payload.body,
            pinned=payload.pinned,
        )

    async def list_announcements(
        self, lecturer: User, offering_id: uuid.UUID, pinned_only: bool = False
    ) -> Sequence[Announcement]:
        await self.get_assigned_offering(lecturer, offering_id)
        return await self.announcement_repo.list_by_offering(offering_id, pinned_only=pinned_only)

    async def list_announcement_response(
        self, lecturer: User, offering_id: uuid.UUID, pinned_only: bool = False
    ) -> dict:
        """Return lecturer-facing announcement list response."""
        announcements = await self.list_announcements(lecturer, offering_id, pinned_only=pinned_only)
        return {
            "announcements": announcements,
            "pagination": {"page": 1, "limit": len(announcements), "total": len(announcements)},
        }

    async def get_announcement(
        self, lecturer: User, offering_id: uuid.UUID, announcement_id: uuid.UUID
    ) -> Announcement:
        await self.get_assigned_offering(lecturer, offering_id)
        ann = await self.announcement_repo.get_by_id(announcement_id)
        if not ann or ann.offering_id != offering_id:
            raise NotFoundError("Announcement not found")
        return ann

    async def update_announcement(
        self,
        lecturer: User,
        offering_id: uuid.UUID,
        announcement_id: uuid.UUID,
        payload: AnnouncementUpdate,
    ) -> Announcement:
        ann = await self.get_announcement(lecturer, offering_id, announcement_id)
        return await self.announcement_repo.update(ann, **payload.model_dump(exclude_none=True))

    async def delete_announcement(
        self, lecturer: User, offering_id: uuid.UUID, announcement_id: uuid.UUID
    ) -> None:
        ann = await self.get_announcement(lecturer, offering_id, announcement_id)
        await self.announcement_repo.delete(ann)

    # -----------------------------------------------------------------------
    # Tasks
    # -----------------------------------------------------------------------

    async def create_task(
        self, lecturer: User, offering_id: uuid.UUID, payload: TaskCreate
    ) -> Task:
        offering = await self.get_assigned_offering(lecturer, offering_id)
        task = await self.task_repo.create(
            offering_id=offering_id,
            title=payload.title,
            description=payload.description,
            due_date=payload.due_date,
            status="draft",
        )
        return task

    async def get_task(self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID) -> Task:
        await self.get_assigned_offering(lecturer, offering_id)
        task = await self.task_repo.get_by_id(task_id)
        if not task or task.offering_id != offering_id:
            raise NotFoundError("Task not found")
        return task

    async def list_tasks(
        self, lecturer: User, offering_id: uuid.UUID, status: str | None = None, search: str | None = None
    ) -> Sequence[Task]:
        await self.get_assigned_offering(lecturer, offering_id)
        return await self.task_repo.list_by_offering(offering_id, status=status, search=search)

    async def list_task_response(
        self, lecturer: User, offering_id: uuid.UUID, status: str | None = None, search: str | None = None
    ) -> dict:
        """Return lecturer-facing task list response."""
        tasks = await self.list_tasks(lecturer, offering_id, status=status, search=search)
        items = []
        for task in tasks:
            questions = await self.question_repo.list_by_task(task.id)
            # score is derived from sub-questions. Sub-questions have parent_question_id != None
            # or if flat, we just sum all scores. Let's sum only sub-questions for accuracy if hierarchy exists,
            # or all if no hierarchy yet. Wait, in our schema, sub-questions carry the score.
            total_score = sum(q.score for q in questions if q.parent_question_id is not None)
            
            # Count only main questions
            main_q_count = len([q for q in questions if q.parent_question_id is None])
            
            items.append({
                "id": task.id,
                "title": task.title,
                "due_date": task.due_date,
                "status": task.status,
                "question_count": main_q_count,
                "total_score": total_score,
                "allow_late_submission": task.allow_late_submission,
                "marking_guide_outdated": task.marking_guide_outdated,
                "ai_grading": task.ai_grading,
            })
        return {"tasks": items}

    async def get_task_detail_response(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID
    ) -> dict:
        """Return lecturer-facing task detail response."""
        task = await self.get_task(lecturer, offering_id, task_id)
        all_questions = await self.question_repo.list_by_task(task_id)

        main_questions = [q for q in all_questions if q.parent_question_id is None]
        sub_questions  = [q for q in all_questions if q.parent_question_id is not None]

        q_details = []
        for q_num, mq in enumerate(main_questions, start=1):
            subs = [sq for sq in sub_questions if sq.parent_question_id == mq.id]
            q_details.append({
                "id": mq.id,
                "task_id": mq.task_id,
                "number": q_num,
                "text": mq.text,
                "score": sum(sq.score for sq in subs),
                "sub_questions": [
                    {
                        "id": sq.id,
                        "number": sub_num,
                        "text": sq.text,
                        "score": sq.score,
                    }
                    for sub_num, sq in enumerate(subs, start=1)
                ],
            })

        return {
            "id": task.id,
            "offering_id": task.offering_id,
            "title": task.title,
            "description": task.description,
            "due_date": task.due_date,
            "status": task.status,
            "allow_late_submission": task.allow_late_submission,
            "total_score": sum(q["score"] for q in q_details),
            "marking_guide_id": task.marking_guide_id,
            "marking_guide_outdated": task.marking_guide_outdated,
            "ai_grading": task.ai_grading,
            "questions": q_details,
        }

    async def export_questions(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, template_name: str = "default_questions"
    ) -> bytes:
        from docxtpl import DocxTemplate
        task_data = await self.get_task_detail_response(lecturer, offering_id, task_id)
        
        tpl_path = os.path.join(os.path.dirname(__file__), "..", "templates", "docx", f"{template_name}.docx")
        if not os.path.exists(tpl_path):
            raise NotFoundError("Template not found")
            
        doc = DocxTemplate(tpl_path)
        doc.render(task_data)
        
        file_stream = io.BytesIO()
        doc.save(file_stream)
        return file_stream.getvalue()

    async def export_marking_guide(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, template_name: str = "default_marking_guide"
    ) -> bytes:
        from docxtpl import DocxTemplate
        task_data = await self.get_task_detail_response(lecturer, offering_id, task_id)
        if not task_data["marking_guide_id"]:
            raise ValidationError("Task does not have a marking guide.")
        
        mg = await self.get_marking_guide(lecturer, offering_id, task_id)
        task_data["questions"] = mg.parsed_json or []
        
        tpl_path = os.path.join(os.path.dirname(__file__), "..", "templates", "docx", f"{template_name}.docx")
        if not os.path.exists(tpl_path):
            raise NotFoundError("Template not found")
            
        doc = DocxTemplate(tpl_path)
        doc.render(task_data)
        
        file_stream = io.BytesIO()
        doc.save(file_stream)
        return file_stream.getvalue()

    async def update_task(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, payload: TaskUpdate
    ) -> Task:
        task = await self.get_task(lecturer, offering_id, task_id)
        updates = payload.model_dump(exclude_none=True)
        
        # Check draft-only guard for non-allow_late_submission fields
        guarded_fields = {"title", "description", "due_date", "session_id"}
        if task.status != "draft" and any(k in guarded_fields for k in updates.keys()):
            raise ValidationError("Cannot modify task details after publishing (except late submission toggle).")
            
        return await self.task_repo.update(task, **updates)

    async def delete_task(self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID) -> None:
        task = await self.get_task(lecturer, offering_id, task_id)
        if task.status != "draft":
            raise ValidationError("Only draft tasks can be deleted.")
        await self.task_repo.delete(task)

    async def publish_task(self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID) -> Task:
        task = await self.get_task(lecturer, offering_id, task_id)
        if task.status != "draft":
            raise ValidationError("Task is already published or closed.")
        if not task.due_date:
            raise ValidationError("Due date must be set before publishing.")
            
        all_questions = await self.question_repo.list_by_task(task_id)
        main_questions = [q for q in all_questions if q.parent_question_id is None]
        if not main_questions:
            raise ValidationError("Task must have at least one question before publishing.")
            
        for mq in main_questions:
            subs = [sq for sq in all_questions if sq.parent_question_id == mq.id]
            if not subs:
                raise ValidationError(f"Question '{mq.text[:30]}...' must have at least one sub-question.")
                
        return await self.task_repo.update(
            task, 
            status="published", 
            published_at=datetime.now(UTC)
        )

    async def toggle_ai_grading(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, enabled: bool,
        arq: ArqRedis | None = None,
    ) -> Task:
        task = await self.get_task(lecturer, offering_id, task_id)
        if enabled and not task.marking_guide_id:
            raise ValidationError("Cannot enable AI grading without a marking guide")
        updated_task = await self.task_repo.update(task, ai_grading=enabled)

        # When enabling, enqueue all submissions that haven't been graded yet
        if enabled and task.marking_guide_id and arq is not None:
            from app.services.auto_grading import AutoGradingService
            auto_svc = AutoGradingService(self._session)
            count = await auto_svc.enqueue_ungraded_for_task(task_id, task.marking_guide_id, arq)
            import structlog as _sl
            _sl.get_logger().info(
                "auto_grade.toggle_enabled.bulk_enqueued",
                task_id=str(task_id),
                enqueued_count=count,
            )

        return updated_task

    async def set_late_submission(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, allow: bool
    ) -> Task:
        task = await self.get_task(lecturer, offering_id, task_id)
        return await self.task_repo.update(task, allow_late_submission=allow)

    # -----------------------------------------------------------------------
    # Marking Guide
    # -----------------------------------------------------------------------

    async def create_marking_guide(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, payload: MarkingGuideCreateRequest,
        arq: ArqRedis | None = None,
    ) -> MarkingGuide:
        """Persist a structured marking guide. Accepts only pre-built question JSON.
        
        If replace=True and a guide already exists, the old guide's AI grades are
        invalidated first, then the old guide is deleted.
        If replace=False (default) and a guide already exists, raises ValidationError.
        Validates that guide question numbers are a subset of existing task question numbers.
        If ai_grading is already enabled on the task, enqueues all ungraded submissions.
        """
        from app.services.auto_grading import AutoGradingService
        task = await self.get_task(lecturer, offering_id, task_id)

        if task.marking_guide_id:
            if not payload.replace:
                raise ValidationError(
                    "Task already has a marking guide. Use replace=true to overwrite it."
                )
            # Invalidate AI grades for the old guide before deleting it
            auto_svc = AutoGradingService(self._session)
            await auto_svc.invalidate_ai_grades(task_id, task.marking_guide_id)
            # Delete the existing guide first, then reload task
            await self.delete_marking_guide(lecturer, offering_id, task_id)
            task = await self.get_task(lecturer, offering_id, task_id)

        # Soft-validate: guide question numbers must be a subset of task question numbers
        task_questions_list = await self.list_questions(lecturer, offering_id, task_id)
        task_q_numbers = {q["number"] for q in task_questions_list}
        guide_q_numbers = {q.number for q in payload.questions}
        invalid = guide_q_numbers - task_q_numbers
        if invalid:
            raise ValidationError(
                f"Marking guide references question number(s) {sorted(invalid)} "
                f"that do not exist on this task."
            )

        guide_questions = [q.model_dump() for q in payload.questions]
        guide = await self.marking_guide_repo.create(
            task_id=task.id,
            file_url=None,
            raw_text=None,
            parsed_json=guide_questions,
        )
        await self.task_repo.update(task, marking_guide_id=guide.id, marking_guide_outdated=False)

        # If AI grading was already enabled, enqueue ungraded submissions
        if task.ai_grading and arq is not None:
            from app.services.auto_grading import AutoGradingService
            auto_svc = AutoGradingService(self._session)
            count = await auto_svc.enqueue_ungraded_for_task(task_id, guide.id, arq)
            import structlog as _sl
            _sl.get_logger().info(
                "auto_grade.create_guide.bulk_enqueued",
                task_id=str(task_id),
                guide_id=str(guide.id),
                enqueued_count=count,
            )

        return guide

    async def generate_marking_guide(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, payload: GenerateMarkingGuideRequest
    ) -> list[dict]:
        """AI-parse a marking guide from a document or text. Preview-only — nothing is persisted.
        
        The source file is deleted from storage after extraction since it was uploaded
        only for this temporary extraction purpose.
        """
        import json
        await self.get_task(lecturer, offering_id, task_id)

        # Fetch existing questions to pass for cross-validation
        original_questions = await self.list_questions(lecturer, offering_id, task_id)
        original_questions_json = json.dumps(original_questions, default=str) if original_questions else None

        ai = self._get_task_ai()
        return await ai.parse_marking_guide(
            source_text=payload.source_text,
            file_url=payload.file_url,
            original_questions_json=original_questions_json,
            delete_source_file=True,  # clean up the upload after extraction
        )


    async def get_marking_guide(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID
    ) -> MarkingGuide:
        task = await self.get_task(lecturer, offering_id, task_id)
        if not task.marking_guide_id:
            raise NotFoundError("No marking guide exists for this task.")
        guide = await self.marking_guide_repo.get_by_id(task.marking_guide_id)
        if not guide:
            raise NotFoundError("Marking guide not found.")
        return guide

    async def update_marking_guide(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, payload: MarkingGuideUpdateRequest,
        arq: ArqRedis | None = None,
    ) -> MarkingGuide:
        """Atomic full-replace of the marking guide questions list.

        Existing AI grades are invalidated because the rubric changed.
        If ai_grading is enabled, all submissions are re-enqueued.
        """
        task = await self.get_task(lecturer, offering_id, task_id)
        guide = await self.get_marking_guide(lecturer, offering_id, task_id)
        
        # Invalidate stale AI grades tied to the current guide content
        from app.services.auto_grading import AutoGradingService
        auto_svc = AutoGradingService(self._session)
        await auto_svc.invalidate_ai_grades(task_id, guide.id)

        guide_questions = [q.model_dump() for q in payload.questions]
        # Reset outdated flag on the task since it is being manually updated
        await self.task_repo.update(task, marking_guide_outdated=False)
        updated_guide = await self.marking_guide_repo.update(guide, parsed_json=guide_questions)

        # Re-enqueue all submissions if AI grading is on
        if task.ai_grading and arq is not None:
            count = await auto_svc.enqueue_ungraded_for_task(task_id, guide.id, arq)
            import structlog as _sl
            _sl.get_logger().info(
                "auto_grade.update_guide.bulk_enqueued",
                task_id=str(task_id),
                guide_id=str(guide.id),
                enqueued_count=count,
            )

        return updated_guide

    async def delete_marking_guide(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID
    ) -> None:
        task = await self.get_task(lecturer, offering_id, task_id)
        if not task.marking_guide_id:
            raise ValidationError("No marking guide exists to delete.")

        # Wipe all AI grades tied to this guide before removing it
        from app.services.auto_grading import AutoGradingService
        auto_svc = AutoGradingService(self._session)
        await auto_svc.invalidate_ai_grades(task_id, task.marking_guide_id)

        guide = await self.marking_guide_repo.get_by_id(task.marking_guide_id)
        if guide:
            await self.marking_guide_repo.delete(guide)
            
        updates = {"marking_guide_id": None}
        if task.ai_grading:
            updates["ai_grading"] = False
        await self.task_repo.update(task, **updates)

    # -----------------------------------------------------------------------
    # Questions
    # -----------------------------------------------------------------------

    async def replace_questions(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, payload: ReplaceQuestionsRequest
    ) -> list[dict]:
        task = await self.get_task(lecturer, offering_id, task_id)
        if task.status != "draft":
            raise ValidationError("Cannot edit questions on a published task.")
            
        await self.question_repo.delete_by_task(task_id)
        
        q_details = []
        for q_write in payload.questions:
            mq = await self.question_repo.create(
                task_id=task_id, text=q_write.text, score=0.0
            )
            sub_results = []
            for sq_write in q_write.sub_questions:
                sq = await self.question_repo.create(
                    task_id=task_id, text=sq_write.text, score=sq_write.score, parent_question_id=mq.id
                )
                sub_results.append({
                    "id": sq.id, "number": sq_write.number, "text": sq.text, "score": sq.score
                })
            q_details.append({
                "id": mq.id, "task_id": task_id, "number": q_write.number,
                "text": mq.text, "score": sum(sq["score"] for sq in sub_results),
                "sub_questions": sub_results
            })
            
        if task.marking_guide_id:
            await self.task_repo.update(task, marking_guide_outdated=True)
            
        return q_details

    async def list_questions(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID
    ) -> list[dict]:
        task = await self.get_task(lecturer, offering_id, task_id)
        all_questions = await self.question_repo.list_by_task(task_id)
        main_questions = [q for q in all_questions if q.parent_question_id is None]
        sub_questions  = [q for q in all_questions if q.parent_question_id is not None]

        q_details = []
        for q_num, mq in enumerate(main_questions, start=1):
            subs = [sq for sq in sub_questions if sq.parent_question_id == mq.id]
            q_details.append({
                "id": mq.id, "task_id": mq.task_id, "number": q_num,
                "text": mq.text, "score": sum(sq.score for sq in subs),
                "sub_questions": [
                    {
                        "id": sq.id, "number": sub_num, "text": sq.text, "score": sq.score
                    } for sub_num, sq in enumerate(subs, start=1)
                ]
            })
        return q_details

    async def generate_questions(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, payload
    ) -> list[dict]:
        task = await self.get_task(lecturer, offering_id, task_id)
        if task.status != "draft":
            raise ValidationError("Cannot generate questions for a published task.")
            
        # Returns preview JSON, NOT saved to DB
        ai = self._get_task_ai()
        return await ai.generate_questions(
            source_text=payload.source_text, file_url=payload.file_url,
            delete_source_file=True,  # clean up the upload after extraction
        )

    # -----------------------------------------------------------------------
    # Submissions
    # -----------------------------------------------------------------------

    async def list_submissions(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, graded: bool | None = None, is_late: bool | None = None
    ) -> Sequence[Submission]:
        await self.get_task(lecturer, offering_id, task_id)
        return await self.submission_repo.list_by_task(task_id, graded=graded) # Note: repo might need is_late support

    async def list_submission_response(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, graded: bool | None = None, is_late: bool | None = None
    ) -> dict:
        """Return lecturer-facing submission list response."""
        submissions = await self.list_submissions(lecturer, offering_id, task_id, graded=graded)
        if is_late is not None:
            submissions = [s for s in submissions if s.is_late == is_late]
            
        items = []
        for submission in submissions:
            student = await self.user_repo.get_by_id(submission.student_id)
            items.append({
                "id": submission.id,
                "student_id": submission.student_id,
                "student_name": f"{student.first_name} {student.last_name}" if student else "Unknown",
                "submitted_at": submission.submitted_at,
                "is_late": submission.is_late,
                "total_score": submission.total_score,
                "grading_status": submission.grading_status,
                "file_url": submission.file_url,
            })
        return {"submissions": items}

    async def get_submission(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, submission_id: uuid.UUID
    ) -> Submission:
        await self.get_task(lecturer, offering_id, task_id)
        sub = await self.submission_repo.get_by_id(submission_id)
        if not sub or sub.task_id != task_id:
            raise NotFoundError("Submission not found")
        return sub

    async def get_submission_download_url(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, submission_id: uuid.UUID
    ) -> str:
        sub = await self.get_submission(lecturer, offering_id, task_id, submission_id)
        if not sub.file_url:
            raise ValidationError("Submission has no attached document")
            
        from app.services.storage import storage_service
        return await storage_service.get_download_url(sub.file_url)

    async def get_submission_detail(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, submission_id: uuid.UUID
    ) -> dict:
        sub = await self.get_submission(lecturer, offering_id, task_id, submission_id)
            
        all_questions = await self.question_repo.list_by_task(task_id)
        main_questions = [q for q in all_questions if q.parent_question_id is None]
        sub_questions  = [q for q in all_questions if q.parent_question_id is not None]
        
        grades = await self.sub_question_grade_repo.list_by_submission(submission_id)
        grade_map = {g.question_id: g for g in grades}

        breakdown = []
        max_total = 0.0
        
        for q_num, mq in enumerate(main_questions, start=1):
            subs = [sq for sq in sub_questions if sq.parent_question_id == mq.id]
            sub_scores = []
            q_total = 0.0
            q_max = 0.0
            
            for s_num, sq in enumerate(subs, start=1):
                grade = grade_map.get(sq.id)
                ai = grade.ai_score if grade else None
                real = grade.real_score if grade else None
                q_total += real or 0.0
                q_max += sq.score
                sub_scores.append({
                    "sub_question_id": sq.id,
                    "sub": f"Q{q_num}.{s_num}",
                    "ai_score": ai,
                    "real_score": real,
                    "feedback": grade.feedback if grade else None,
                    "max": sq.score
                })
            max_total += q_max
            breakdown.append({
                "question": f"Q{q_num}",
                "total": q_total,
                "max": q_max,
                "sub_scores": sub_scores
            })
            
        return {
            "id": sub.id,
            "task_id": sub.task_id,
            "student_id": sub.student_id,
            "submitted_at": sub.submitted_at,
            "is_late": sub.is_late,
            "grading_status": sub.grading_status,
            "marking_guide_id": sub.marking_guide_id,
            "total_score": sub.total_score,
            "max_score": max_total,
            "graded_at": sub.graded_at,
            "file_url": sub.file_url,
            "breakdown": breakdown
        }

    async def grade_submission(
        self,
        lecturer: User,
        offering_id: uuid.UUID,
        task_id: uuid.UUID,
        submission_id: uuid.UUID,
        payload: GradeSubmissionRequest,
    ) -> Submission:
        sub = await self.get_submission(lecturer, offering_id, task_id, submission_id)
        
        for grade_item in payload.grades:
            grade_record = await self.sub_question_grade_repo.get_by_submission_and_question(
                submission_id, grade_item.sub_question_id
            )
            if not grade_record:
                # If AI hasn't graded it, a record might not exist yet. Create it.
                grade_record = await self.sub_question_grade_repo.create(
                    submission_id=submission_id,
                    question_id=grade_item.sub_question_id,
                    marking_guide_id=sub.marking_guide_id,
                    real_score=grade_item.real_score,
                    feedback=grade_item.feedback,
                )
            else:
                await self.sub_question_grade_repo.update(
                    grade_record, real_score=grade_item.real_score, feedback=grade_item.feedback
                )
                
        # Recompute total score
        all_grades = await self.sub_question_grade_repo.list_by_submission(submission_id)
        total = sum(g.real_score for g in all_grades if g.real_score is not None)
        
        return await self.submission_repo.update(
            sub,
            total_score=total,
            grading_status="manually_adjusted",
            graded_at=datetime.now(UTC),
        )

    async def approve_ai_grades(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, submission_ids: list[uuid.UUID]
    ) -> int:
        await self.get_task(lecturer, offering_id, task_id)
        count = 0
        for sub_id in submission_ids:
            sub = await self.submission_repo.get_by_id(sub_id)
            if not sub or sub.task_id != task_id:
                continue
                
            grades = await self.sub_question_grade_repo.list_by_submission(sub_id)
            for grade in grades:
                if grade.ai_score is not None and grade.real_score is None:
                    await self.sub_question_grade_repo.update(grade, real_score=grade.ai_score)
                    
            # Recompute total
            all_grades = await self.sub_question_grade_repo.list_by_submission(sub_id)
            total = sum(g.real_score for g in all_grades if g.real_score is not None)
            
            await self.submission_repo.update(
                sub,
                total_score=total,
                grading_status="approved",
                graded_at=datetime.now(UTC),
            )
            count += 1
        return count

    async def regrade_submissions(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, submission_ids: list[uuid.UUID],
        arq: ArqRedis,
    ) -> int:
        """Force a regrade of specific submissions using the current marking guide."""
        task = await self.get_task(lecturer, offering_id, task_id)
        if not task.ai_grading or not task.marking_guide_id:
            from app.exceptions import ValidationError
            raise ValidationError("Task does not have AI grading enabled with a valid marking guide.")
            
        from app.services.auto_grading import AutoGradingService
        auto_svc = AutoGradingService(self._session)
        count = 0
        for sub_id in submission_ids:
            sub = await self.submission_repo.get_by_id(sub_id)
            if sub and sub.task_id == task_id:
                await auto_svc.enqueue_for_grading(sub_id, arq)
                count += 1
                
        return count

    # -----------------------------------------------------------------------
    # Gradebook
    # -----------------------------------------------------------------------

    async def get_gradebook(
        self, lecturer: User, offering_id: uuid.UUID
    ) -> Sequence[GradebookEntry]:
        await self.get_assigned_offering(lecturer, offering_id)
        return await self.gradebook_repo.list_by_offering(offering_id)

    async def update_gradebook_entry(
        self,
        lecturer: User,
        offering_id: uuid.UUID,
        student_id: uuid.UUID,
        manual_grade: str | None,
        notes: str | None,
    ) -> GradebookEntry:
        await self.get_assigned_offering(lecturer, offering_id)
        entry = await self.gradebook_repo.get_by_student_and_offering(student_id, offering_id)
        if not entry:
            entry = await self.gradebook_repo.create(
                offering_id=offering_id,
                student_id=student_id,
                manual_grade=manual_grade,
                notes=notes,
            )
        else:
            updates = {}
            if manual_grade is not None:
                updates["manual_grade"] = manual_grade
            if notes is not None:
                updates["notes"] = notes
            entry = await self.gradebook_repo.update(entry, **updates)
        return entry
