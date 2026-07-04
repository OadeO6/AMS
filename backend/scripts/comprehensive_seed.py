import asyncio
import sys
import os
import uuid
import io
from datetime import datetime, timedelta, timezone

# Add src to path so we can import app modules
sys.path.append(os.path.join(os.getcwd(), "src"))

from sqlalchemy import select, text
from app.core.database import AsyncSessionFactory
from app.core.security import get_password_hash
from app.services.storage import storage_service
from app.models.academic_session import AcademicSession, Semester, SemesterName
from app.models.announcement import Announcement, AnnouncementView
from app.models.class_session import Attendance, ClassSession
from app.models.course import Course, CourseOffering, CourseRegistration, OfferingLecturer
from app.models.department import Department
from app.models.faculty import Faculty
from app.models.gradebook import AITutorRule, GradebookEntry
from app.models.material import Material
from app.models.notification import Notification, NotificationChannel, NotificationStatus
from app.models.task import Answer, Question, Submission, Task
from app.models.user import User, UserRole

async def seed_database():
    print("🚀 Starting comprehensive database seed...")
    
    # Pre-generate common password hash to save time
    password_hash = get_password_hash("password123")

    async with AsyncSessionFactory() as session:
        # 1. Truncate Tables
        print("🗑️  Truncating existing tables...")
        await session.execute(text("TRUNCATE TABLE faculties, academic_sessions, users CASCADE;"))
        await session.commit()
        
        # 2. Academic Sessions
        print("📅 Creating Academic Sessions...")
        acad_session = AcademicSession(name="2025/2026")
        session.add(acad_session)
        await session.flush()
        
        sem_first = Semester(
            academic_session_id=acad_session.id,
            name=SemesterName.FIRST.value,
            start_date=datetime(2025, 9, 1).date(),
            end_date=datetime(2026, 1, 31).date(),
            is_active=False
        )
        sem_second = Semester(
            academic_session_id=acad_session.id,
            name=SemesterName.SECOND.value,
            start_date=datetime(2026, 2, 1).date(),
            end_date=datetime(2026, 6, 30).date(),
            is_active=True
        )
        session.add_all([sem_first, sem_second])
        await session.flush()
        
        # 3. Faculty & Departments
        print("🏛️  Creating Faculties and Departments...")
        eng_faculty = Faculty(name="Faculty of Engineering", code="ENG")
        session.add(eng_faculty)
        await session.flush()
        
        ece_dept = Department(faculty_id=eng_faculty.id, name="Electronics and Computer Engineering", code="ECE")
        mee_dept = Department(faculty_id=eng_faculty.id, name="Mechanical Engineering", code="MEE")
        session.add_all([ece_dept, mee_dept])
        await session.flush()
        
        # 4. Users
        print("👥 Creating Users (Admin, HODs, Lecturers, Students)...")
        # Admin
        admin = User(
            email="admin@lasu.edu.ng",
            hashed_password=password_hash,
            first_name="System",
            last_name="Admin",
            roles=[UserRole.ADMIN.value],
            is_active=True
        )
        
        # HODs
        hod_ece = User(
            email="hod.ece@lasu.edu.ng",
            hashed_password=password_hash,
            first_name="ECE",
            last_name="HOD",
            roles=[UserRole.HOD.value, UserRole.LECTURER.value],
            department_id=ece_dept.id,
            staff_id="STF-HOD-01",
            is_authorized=True,
            is_active=True
        )
        hod_mee = User(
            email="hod.mee@lasu.edu.ng",
            hashed_password=password_hash,
            first_name="MEE",
            last_name="HOD",
            roles=[UserRole.HOD.value, UserRole.LECTURER.value],
            department_id=mee_dept.id,
            staff_id="STF-HOD-02",
            is_authorized=True,
            is_active=True
        )
        
        # Lecturers
        lecturers = []
        for i in range(1, 5):
            dept_id = ece_dept.id if i <= 2 else mee_dept.id
            dept_code = "ece" if i <= 2 else "mee"
            lecturer = User(
                email=f"lecturer{i}.{dept_code}@lasu.edu.ng",
                hashed_password=password_hash,
                first_name="Prof",
                last_name=f"Lecturer {i}",
                roles=[UserRole.LECTURER.value],
                department_id=dept_id,
                staff_id=f"STF-LEC-0{i}",
                is_authorized=True,
                is_active=True
            )
            lecturers.append(lecturer)
            
        # Students
        students = []
        for i in range(1, 21):
            dept_id = ece_dept.id if i <= 10 else mee_dept.id
            student = User(
                email=f"student{i}@lasu.edu.ng",
                hashed_password=password_hash,
                first_name="Student",
                last_name=f"{i}",
                roles=[UserRole.STUDENT.value],
                department_id=dept_id,
                matric_num=f"2500{i:02d}",
                admission_year=2025,
                admission_session="2025/2026",
                is_active=True
            )
            students.append(student)
            
        session.add_all([admin, hod_ece, hod_mee] + lecturers + students)
        await session.flush()
        
        # Assign HODs to departments
        ece_dept.hod_id = hod_ece.id
        mee_dept.hod_id = hod_mee.id
        await session.flush()
        
        # 5. Courses & Offerings
        print("📚 Creating Courses and Offerings...")
        courses = [
            Course(department_id=ece_dept.id, title="Digital Logic Design", code="ECE 201", units=3, description="Intro to digital logic"),
            Course(department_id=ece_dept.id, title="Microprocessors", code="ECE 302", units=4, description="Microprocessor arch"),
            Course(department_id=mee_dept.id, title="Thermodynamics", code="MEE 201", units=3, description="Laws of thermo"),
            Course(department_id=mee_dept.id, title="Fluid Mechanics", code="MEE 301", units=3, description="Fluid dynamics"),
        ]
        session.add_all(courses)
        await session.flush()
        
        offerings = []
        offering_lecturers = []
        for i, course in enumerate(courses):
            offering = CourseOffering(course_id=course.id, semester_id=sem_second.id, is_active=True)
            session.add(offering)
            await session.flush()
            offerings.append(offering)
            
            # Assign a lecturer and HOD to the offering
            lec = lecturers[0] if i < 2 else lecturers[2]
            offering_lecturers.append(OfferingLecturer(offering_id=offering.id, lecturer_id=lec.id))
            hod = hod_ece if i < 2 else hod_mee
            offering_lecturers.append(OfferingLecturer(offering_id=offering.id, lecturer_id=hod.id))
            
        session.add_all(offering_lecturers)
        await session.flush()
        
        # 6. Enrollment
        print("🎓 Enrolling Students...")
        registrations = []
        for i, student in enumerate(students):
            # ECE students get first 2 courses, MEE students get last 2
            student_courses = offerings[:2] if i < 10 else offerings[2:]
            for offering in student_courses:
                registrations.append(CourseRegistration(
                    offering_id=offering.id,
                    student_id=student.id,
                    status="approved"
                ))
        session.add_all(registrations)
        await session.flush()
        
        # 7. Materials (Dummy PDF upload)
        print("📄 Uploading Dummy Course Materials...")
        materials = []
        for offering in offerings:
            uploader = hod_ece.id if offering.course.department_id == ece_dept.id else hod_mee.id
            
            # Just generate a fake public PDF URL directly instead of actually uploading to MinIO
            file_key = "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf"
            
            material = Material(
                offering_id=offering.id,
                uploaded_by=uploader,
                title=f"Notes for {offering.course.code}",
                type="note",
                file_url=file_key,
                visibility="both",
                indexed=True,
                indexed_at=datetime.now(timezone.utc)
            )
            materials.append(material)
            
        session.add_all(materials)
        await session.flush()
        
        # 8. Class Sessions & Attendance
        print("⏰ Creating Class Sessions & Attendance...")
        now = datetime.now(timezone.utc)
        class_sessions = []
        attendances = []
        
        for offering in offerings:
            uploader = hod_ece.id if offering.course.department_id == ece_dept.id else hod_mee.id
            
            # Past session
            past_session = ClassSession(
                offering_id=offering.id,
                lecturer_id=uploader,
                title="Week 1 Introduction",
                scheduled_at=now - timedelta(days=7),
                venue="Lecture Hall A",
                status="completed",
                notes="Good session."
            )
            # Upcoming session
            upcoming_session = ClassSession(
                offering_id=offering.id,
                lecturer_id=uploader,
                title="Week 2 Advanced Topics",
                scheduled_at=now + timedelta(days=2),
                venue="Lecture Hall B",
                status="upcoming"
            )
            session.add_all([past_session, upcoming_session])
            await session.flush()
            class_sessions.extend([past_session, upcoming_session])
            
            # Attendance for past session
            course_students = students[:10] if offering.course.department_id == ece_dept.id else students[10:]
            for student in course_students:
                attendances.append(Attendance(
                    session_id=past_session.id,
                    student_id=student.id,
                    status="present" if student.id != course_students[0].id else "absent",
                    marked_at=now - timedelta(days=6),
                    marked_by=uploader
                ))
                
            # Announcements
            ann = Announcement(
                offering_id=offering.id,
                title=f"Welcome to {offering.course.code}",
                body="Please ensure you check the syllabus and prepare for next week's session.",
                lecturer_id=uploader,
                pinned=True,
            )
            session.add(ann)
            await session.flush()
            
            for student in course_students[:5]:
                ann_view = AnnouncementView(
                    announcement_id=ann.id,
                    student_id=student.id,
                    viewed_at=now - timedelta(days=1)
                )
                session.add(ann_view)
            
        session.add_all(attendances)
        await session.flush()
        
        # 8.5 Notifications
        print("🔔 Creating Notifications...")
        notifications = []
        for student in students:
            notif = Notification(
                user_id=student.id,
                event="course.welcome",
                channel=NotificationChannel.INAPP,
                title="Welcome to the Semester",
                body="We are glad to have you back for the new academic session.",
                status=NotificationStatus.PENDING,
            )
            notifications.append(notif)
        session.add_all(notifications)
        await session.flush()
        
        # 9. Tasks, Submissions & Grades
        print("📝 Creating Tasks, Submissions & Grades...")
        for offering in offerings:
            uploader = hod_ece.id if offering.course.department_id == ece_dept.id else hod_mee.id
            
            task = Task(
                offering_id=offering.id,
                session_id=None,
                title="Midterm Assessment",
                description="Answer all questions.",
                due_date=now + timedelta(days=5),
                ai_grading=False
            )
            session.add(task)
            await session.flush()
            
            q1 = Question(task_id=task.id, text="What is the capital of Nigeria?", type="mcq", score=5.0, options=["Lagos", "Abuja", "Kano", "Ibadan"])
            q2 = Question(task_id=task.id, text="Explain the fundamental principle of this course.", type="free_text", score=15.0)
            session.add_all([q1, q2])
            await session.flush()
            
            course_students = students[:10] if offering.course.department_id == ece_dept.id else students[10:]
            for student in course_students[:5]: # Only first 5 students submit
                submission = Submission(
                    task_id=task.id,
                    student_id=student.id,
                    submitted_at=now - timedelta(days=1),
                    grading_status="manually_graded",
                    total_score=18.0,
                    graded_at=now
                )
                session.add(submission)
                await session.flush()
                
                a1 = Answer(submission_id=submission.id, question_id=q1.id, selected_option="Abuja", score=5.0)
                a2 = Answer(submission_id=submission.id, question_id=q2.id, text_answer="The principle is based on physics.", score=13.0, feedback="Good, but could be more detailed.")
                session.add_all([a1, a2])
            
            # Gradebook Entries
            for student in course_students:
                gb_entry = GradebookEntry(
                    offering_id=offering.id,
                    student_id=student.id,
                    manual_grade="A" if student.id != course_students[0].id else "B",
                    notes="Excellent performance."
                )
                session.add(gb_entry)
            await session.flush()
            
            # AI Tutor Rule
            ai_rule = AITutorRule(
                offering_id=offering.id,
                rules="Be a friendly, Socratic tutor. Never give direct answers."
            )
            session.add(ai_rule)
            await session.flush()

        await session.commit()
        print("✅ Database successfully seeded!")

if __name__ == "__main__":
    asyncio.run(seed_database())
