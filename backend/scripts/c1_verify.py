import asyncio
import uuid
import httpx
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update
from app.main import app
from app.core.database import AsyncSessionFactory
from app.models.tutor import ChatSession, ChatMessage
from app.services.gemini_wrapper import get_course_outline

async def run_c1_checks():
    print("Starting C1-VERIFY Checks...")

    async with AsyncSessionFactory() as db:
        # Step 4: Check get_course_outline's no-outline case
        print("\n--- Checking get_course_outline ---")
        from app.models.course import CourseOffering, Course
        from app.models.academic_session import Semester
        from app.models.department import Department
        
        dept = await db.scalar(select(Department).limit(1))
        sem = await db.scalar(select(Semester).limit(1))
        
        course_id = uuid.uuid4()
        course = Course(id=course_id, department_id=dept.id, title=f"Test Course No Outline", code=f"TCNO{uuid.uuid4().hex[:4]}", units=3, description=None)
        db.add(course)
        
        offering = CourseOffering(id=uuid.uuid4(), course_id=course.id, semester_id=sem.id, is_active=True)
        db.add(offering)
        await db.flush()
        
        outline = await get_course_outline(str(course.id), db)
        is_none = (outline is None)
        print(f"Outline is None? {is_none} (type: {type(outline)})")
        
        # Determine branch logic without hitting Gemini API.
        # We can just call resolve_turn_context directly!
        from app.services.tutor_pipeline import resolve_turn_context
        
        print("\n--- Testing resolve_turn_context Branches ---")
        session_id = uuid.uuid4()
        session = ChatSession(
            id=session_id,
            student_id=uuid.uuid4(),  # doesn't matter for this test
            offering_id=offering.id,
            message_count=7,
            last_gemini_interaction_id="fake_interaction_123",
            rolling_summary="Fake summary"
        )
        
        test_hours = [1, 4, 6, 12, 17.9, 18, 19, 20]
        now = datetime.now(timezone.utc)
        
        for h in test_hours:
            session.last_interaction_at = now - timedelta(hours=h)
            context = await resolve_turn_context(session, db, "Test message")
            print(f"Set to {h} hours ago -> Context Type: {type(context).__name__}")
            
if __name__ == "__main__":
    asyncio.run(run_c1_checks())
