import asyncio
import uuid
import httpx
from sqlalchemy import select, func

from app.main import app
from app.core.database import AsyncSessionFactory
from app.models.tutor import GeminiUsageLog

async def verify_chat_turn_wiring():
    print("--- Verifying F2 Rate Limiter Wiring ---")
    
    # Send a request to F2 via httpx test client.
    # To bypass auth, we reuse the g3_pilot_check setup.
    from scripts.g3_pilot_check import get_or_create_offering, get_or_create_test_student
    
    class AuthState:
        current_user = None
        
    from app.dependencies import get_student, get_current_user
    app.dependency_overrides[get_student] = lambda: AuthState.current_user
    app.dependency_overrides[get_current_user] = lambda: AuthState.current_user
    
    async with AsyncSessionFactory() as db:
        c_session, o_session = await get_or_create_offering(db, with_outline=True)
        student_reg = await get_or_create_test_student(db, "b3_tester@test.com", True, o_session.id)
        await db.commit()
        AuthState.current_user = student_reg
    
    # We trigger app startup to init the rate limiter!
    from app.core.events import lifespan
    async with lifespan(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            # Create session
            res_f1 = await client.post("/api/v1/tutor/sessions", json={"offering_id": str(o_session.id)})
            res_f1.raise_for_status()
            session_id = res_f1.json()["id"]
            
            # Count existing logs
            async with AsyncSessionFactory() as db:
                initial_count = await db.scalar(select(func.count()).select_from(GeminiUsageLog))
                
            print(f"Initial UsageLog count: {initial_count}")
            
            # Send chat message
            res_f2 = await client.post(f"/api/v1/tutor/sessions/{session_id}/chat", json={"student_message": "Testing the rate limiter."})
            res_f2.raise_for_status()
            
            # Check logs
            async with AsyncSessionFactory() as db:
                final_count = await db.scalar(select(func.count()).select_from(GeminiUsageLog))
                recent_log = await db.scalar(select(GeminiUsageLog).order_by(GeminiUsageLog.created_at.desc()).limit(1))
                
            print(f"Final UsageLog count: {final_count}")
            if recent_log:
                print(f"Recent log: call_type={recent_log.call_type}, status_code={recent_log.status_code}, was_rate_limited={recent_log.was_rate_limited}")
            
if __name__ == "__main__":
    asyncio.run(verify_chat_turn_wiring())
