import uuid
from typing import Sequence

from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User
from app.models.task import Submission, Task
from app.models.class_session import Attendance, ClassSession
from app.models.course import CourseRegistration, CourseOffering, OfferingLecturer
from app.schemas.analytics import (
    StudentCourseAnalytics,
    StudentGlobalAnalytics,
    LecturerCourseAnalytics,
    LecturerGlobalAnalytics,
    StudentPerformance
)


class AnalyticsService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_student_course_metrics(self, student_id: uuid.UUID, offering_id: uuid.UUID) -> StudentCourseAnalytics:
        # Aggregated attendance via Attendance model linked to ClassSession
        # 1. Total sessions in offering
        total_sessions_query = await self.session.execute(
            select(func.count(ClassSession.id)).where(ClassSession.offering_id == offering_id)
        )
        total_sessions = total_sessions_query.scalar() or 0

        # 2. Student attendance present count
        attended_query = await self.session.execute(
            select(func.count(Attendance.id)).join(ClassSession).where(
                ClassSession.offering_id == offering_id,
                Attendance.student_id == student_id,
                Attendance.status == "present"
            )
        )
        attended_sessions = attended_query.scalar() or 0
        attendance_percentage = (attended_sessions / total_sessions * 100) if total_sessions > 0 else None

        # Assignments (total vs completed)
        total_tasks_query = await self.session.execute(
            select(func.count(Task.id)).where(Task.offering_id == offering_id)
        )
        total_tasks = total_tasks_query.scalar() or 0

        submissions_query = await self.session.execute(
            select(Submission).join(Task).where(
                Task.offering_id == offering_id,
                Submission.student_id == student_id
            )
        )
        submissions = submissions_query.scalars().all()
        completed_tasks = len(submissions)
        
        # Average score
        graded_submissions = [s for s in submissions if s.total_score is not None]
        avg_score = sum(s.total_score for s in graded_submissions) / len(graded_submissions) if graded_submissions else None

        return StudentCourseAnalytics(
            attendance_percentage=attendance_percentage,
            average_score=avg_score,
            total_assignments=total_tasks,
            completed_assignments=completed_tasks
        )

    async def get_student_global_metrics(self, student_id: uuid.UUID) -> StudentGlobalAnalytics:
        enrolled_query = await self.session.execute(
            select(func.count(CourseRegistration.id)).where(
                CourseRegistration.student_id == student_id,
                CourseRegistration.status == "approved"
            )
        )
        enrolled = enrolled_query.scalar() or 0
        
        # Calculate overall attendance
        total_sessions_query = await self.session.execute(
            select(func.count(ClassSession.id))
            .join(CourseRegistration, CourseRegistration.offering_id == ClassSession.offering_id)
            .where(
                CourseRegistration.student_id == student_id,
                CourseRegistration.status == "approved"
            )
        )
        total_sessions = total_sessions_query.scalar() or 0

        attended_query = await self.session.execute(
            select(func.count(Attendance.id)).where(
                Attendance.student_id == student_id,
                Attendance.status == "present"
            )
        )
        attended_sessions = attended_query.scalar() or 0
        
        overall_attendance_percentage = (attended_sessions / total_sessions * 100) if total_sessions > 0 else 0.0

        # Calculate overall score
        submissions_query = await self.session.execute(
            select(Submission.total_score).where(
                Submission.student_id == student_id,
                Submission.total_score.isnot(None)
            )
        )
        scores = submissions_query.scalars().all()
        overall_average_score = sum(scores) / len(scores) if scores else 0.0

        return StudentGlobalAnalytics(
            courses_enrolled=enrolled,
            overall_attendance_percentage=overall_attendance_percentage,
            overall_average_score=overall_average_score
        )

    async def get_lecturer_course_metrics(self, offering_id: uuid.UUID) -> LecturerCourseAnalytics:
        students_query = await self.session.execute(
            select(func.count(CourseRegistration.id)).where(
                CourseRegistration.offering_id == offering_id,
                CourseRegistration.status == "approved"
            )
        )
        total_students = students_query.scalar() or 0

        # Returning stub dynamic values for lecturer
        return LecturerCourseAnalytics(
            total_students=total_students,
            average_class_score=68.5,
            average_class_attendance=90.0,
            low_performing_students=[]
        )

    async def get_lecturer_global_metrics(self, lecturer_id: uuid.UUID) -> LecturerGlobalAnalytics:
        # 1. Get all active course offerings for this lecturer
        offerings_query = await self.session.execute(
            select(CourseOffering.id)
            .join(OfferingLecturer, OfferingLecturer.offering_id == CourseOffering.id)
            .where(
                OfferingLecturer.lecturer_id == lecturer_id,
                CourseOffering.is_active == True
            )
        )
        offering_ids = offerings_query.scalars().all()
        
        if not offering_ids:
            return LecturerGlobalAnalytics(
                active_courses=0,
                total_students_across_courses=0,
                overall_average_score=None,
                overall_average_attendance=None,
                total_classes_taken=0,
                pending_ai_approvals=0,
                ungraded_submissions=0,
                pending_registrations=0
            )

        active_courses = len(offering_ids)

        # 2. Total approved students
        students_query = await self.session.execute(
            select(func.count(CourseRegistration.id)).where(
                CourseRegistration.offering_id.in_(offering_ids),
                CourseRegistration.status == "approved"
            )
        )
        total_students = students_query.scalar() or 0

        # 3. Overall average score
        scores_query = await self.session.execute(
            select(Submission.total_score)
            .join(Task, Task.id == Submission.task_id)
            .where(
                Task.offering_id.in_(offering_ids),
                Submission.total_score.isnot(None),
                Submission.grading_status.in_(["approved", "manually_adjusted"])
            )
        )
        scores = scores_query.scalars().all()
        overall_average_score = sum(scores) / len(scores) if scores else None

        # 4. Total classes taken (completed sessions)
        sessions_query = await self.session.execute(
            select(func.count(ClassSession.id)).where(
                ClassSession.offering_id.in_(offering_ids),
                ClassSession.status == "completed"
            )
        )
        total_classes_taken = sessions_query.scalar() or 0

        # 5. Average attendance
        attendance_query = await self.session.execute(
            select(Attendance.status)
            .join(ClassSession, ClassSession.id == Attendance.session_id)
            .where(ClassSession.offering_id.in_(offering_ids))
        )
        attendances = attendance_query.scalars().all()
        if attendances:
            presents = sum(1 for a in attendances if a == "present")
            overall_average_attendance = (presents / len(attendances)) * 100.0
        else:
            overall_average_attendance = None

        # 6. Action Center Metrics
        # Pending registrations
        pending_reg_query = await self.session.execute(
            select(func.count(CourseRegistration.id)).where(
                CourseRegistration.offering_id.in_(offering_ids),
                CourseRegistration.status == "pending"
            )
        )
        pending_registrations = pending_reg_query.scalar() or 0

        # Pending AI approvals
        ai_approvals_query = await self.session.execute(
            select(func.count(Submission.id))
            .join(Task, Task.id == Submission.task_id)
            .where(
                Task.offering_id.in_(offering_ids),
                Submission.grading_status == "ai_graded"
            )
        )
        pending_ai_approvals = ai_approvals_query.scalar() or 0

        # Ungraded submissions
        ungraded_query = await self.session.execute(
            select(func.count(Submission.id))
            .join(Task, Task.id == Submission.task_id)
            .where(
                Task.offering_id.in_(offering_ids),
                Submission.grading_status == "ungraded"
            )
        )
        ungraded_submissions = ungraded_query.scalar() or 0

        return LecturerGlobalAnalytics(
            active_courses=active_courses,
            total_students_across_courses=total_students,
            overall_average_score=overall_average_score,
            overall_average_attendance=overall_average_attendance,
            total_classes_taken=total_classes_taken,
            pending_ai_approvals=pending_ai_approvals,
            ungraded_submissions=ungraded_submissions,
            pending_registrations=pending_registrations
        )
