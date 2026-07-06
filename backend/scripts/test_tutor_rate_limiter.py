import asyncio
import uuid
import httpx
from datetime import datetime, timezone
from unittest.mock import patch

from app.main import app
from app.core.database import AsyncSessionFactory
from app.models.user import User, UserRole
from app.models.course import Course, CourseOffering, CourseRegistration
from app.models.tutor import ChatSession, CourseFileSearchStore

async def setup_test_data():
    from sqlalchemy import select
    async with AsyncSessionFactory() as db:
        # Get an existing student
        student = await db.scalar(select(User).where(User.email == "student@example.com"))
        if not student:
            # Fallback to any user with student role
            student = await db.scalar(select(User).where(User.roles.contains(["student"])))
            
        # Get an existing offering
        from app.models.course import CourseOffering
        offering = await db.scalar(select(CourseOffering).limit(1))
        
        # Create 10 sessions for 10 concurrent requests
        session_ids = []
        for _ in range(10):
            session = ChatSession(
                student_id=student.id,
                offering_id=offering.id,
                title="Load Test Session"
            )
            db.add(session)
            await db.flush()
            session_ids.append(session.id)
            
        await db.commit()
        return student, session_ids

class MockResponseEvent:
    def __init__(self, text):
        class Delta:
            type = "text"
            def __init__(self, t): self.text = t
        self.event_type = "step.delta"
        self.delta = Delta(text)

class MockInteractionCompleted:
    def __init__(self):
        self.event_type = "interaction.completed"
        class Interaction:
            id = "mock-id"
            class Usage:
                total_input_tokens = 10
                total_output_tokens = 10
            usage = Usage()
        self.interaction = Interaction()

class MockGenaiClient:
    """Mocks the interactions.create call for load testing."""
    def __init__(self):
        self.mode = "normal"
        self.delay = 1.0
        self.calls = 0

    async def create(self, **kwargs):
        self.calls += 1
        if self.mode == "429":
            class MockResponse:
                headers = {"Retry-After": "2"}
            class APIError(Exception):
                def __init__(self):
                    self.code = 429
                    self.response = MockResponse()
                def __str__(self):
                    return "429 Quota Exceeded"
            raise APIError()
            
        async def stream():
            await asyncio.sleep(self.delay)  # simulate processing time
            yield MockResponseEvent("Hello from mock.")
            yield MockInteractionCompleted()
            
        return stream()

async def run_load_test():
    print("Setting up test data...")
    student, session_ids = await setup_test_data()
    
    from app.dependencies import get_student
    app.dependency_overrides[get_student] = lambda: student

    mock_client = MockGenaiClient()

    async def make_request(client, session_id):
        return await client.post(
            f"/api/v1/tutor/sessions/{session_id}/chat",
            json={"student_message": "Hello tutor"}
        )

    with patch("google.genai.Client") as mock_genai:
        mock_instance = mock_genai.return_value
        mock_instance.aio.interactions.create = mock_client.create

        from app.core.events import lifespan
        async with lifespan(app):
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                print(f"\n--- Test 1: Fair Queuing and Queue Depth (10 concurrent requests) ---")
                print("Queue depth for free tier is 5. We are sending 10 requests.")
                print("Processing time per request is 1s.")
                
                start_time = datetime.now()
                tasks = [make_request(client, sid) for sid in session_ids]
                responses = await asyncio.gather(*tasks, return_exceptions=True)
                duration = (datetime.now() - start_time).total_seconds()
                
                print(f"10 concurrent requests completed in {duration:.2f} seconds.")
                
                # Check for QuotaExhausted responses
                error_count = 0
                success_count = 0
                for r in responses:
                    if isinstance(r, httpx.Response):
                        content = r.text
                        if "event: error" in content and "QuotaExhausted" in content:
                            error_count += 1
                        elif "Hello from mock." in content:
                            success_count += 1
                            
                print(f"Successful responses: {success_count}")
                print(f"QuotaExhausted errors: {error_count}")
                
                if error_count == 0:
                    print("WARNING: Expected QuotaExhausted due to queue overflow, but got none!")
                    print("Are we sure the Rate Limiter is wired up?")
                    
                print(f"\n--- Test 2: Circuit Breaker under 429 Storm ---")
                mock_client.mode = "429"
                mock_client.calls = 0
                
                # Send 5 requests that will trigger 429s
                tasks = [make_request(client, sid) for sid in session_ids[:5]]
                responses = await asyncio.gather(*tasks, return_exceptions=True)
                
                # Send 1 more request. If circuit breaker tripped, it shouldn't even call the mock client
                mock_client.calls = 0
                await make_request(client, session_ids[0])
                
                if mock_client.calls > 0:
                    print("WARNING: Circuit Breaker did not block the call after 5 consecutive 429s.")
                    print("Call went through to Gemini SDK!")
                else:
                    print("SUCCESS: Circuit Breaker blocked the call.")

if __name__ == "__main__":
    asyncio.run(run_load_test())
