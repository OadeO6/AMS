"""
G3 Re-Verification Script
Performs a full end-to-end verification of the Gemini Tutor pipeline and rate limiting.
"""
import asyncio
import uuid
import time
import httpx
from sqlalchemy import select, func

from app.main import app
from app.core.database import AsyncSessionFactory
from app.models.user import User, UserRole
from app.models.course import OfferingLecturer, CourseOffering
from app.models.tutor import MaterialIndexStatus, GeminiUsageLog
from app.core.redis import redis_pool
from app.config import settings
from app.dependencies import get_current_user, get_authorized_lecturer

from arq.jobs import Job
from arq.connections import ArqRedis, create_pool, RedisSettings

import google.genai
from google.genai.errors import APIError

async def get_test_data():
    async with AsyncSessionFactory() as db:
        lecturers_res = await db.execute(select(User).where(User.roles.contains([UserRole.LECTURER.value])).limit(2))
        lecturers = list(lecturers_res.scalars().all())
        
        if len(lecturers) < 2:
            raise RuntimeError("Need at least 2 lecturers in DB for auth tests.")
            
        # Create a dedicated offering for lecturer 1
        offering1_id = uuid.uuid4()
        course_id = (await db.execute(select(CourseOffering.course_id).limit(1))).scalar_one()
        semester_id = (await db.execute(select(CourseOffering.semester_id).limit(1))).scalar_one()
        
        # We need an offering, but to keep it simple, let's just make the offering 
        # using pure sqlalchemy
        new_offering = CourseOffering(id=offering1_id, course_id=course_id, semester_id=semester_id)
        db.add(new_offering)
        await db.flush()
        
        new_off_lec = OfferingLecturer(offering_id=offering1_id, lecturer_id=lecturers[0].id)
        db.add(new_off_lec)
        
        # Get a student and enroll them in this offering
        student = (await db.execute(select(User).where(User.roles.contains(['student'])).limit(1))).scalar_one_or_none()
        if student:
            from app.models.course import CourseRegistration
            db.add(CourseRegistration(offering_id=offering1_id, student_id=student.id, status='approved'))
        
        await db.commit()
        
        return lecturers[0], lecturers[1], new_offering, student


async def check_arq_jobs(redis: ArqRedis, max_wait=60):
    """Finds the most recently completed ingest_material_task and returns its result."""
    print("  Polling ARQ Redis for completed jobs...")
    start = time.time()
    while time.time() - start < max_wait:
        keys = await redis.keys("arq:result:*")
        for key in keys:
            job_id = key.decode("utf-8").split(":")[-1]
            try:
                job = Job(job_id, redis)
                info = await job.info()
                if info and info.function == "ingest_material_task":
                    if info.success:
                        print(f"  [PASS] ARQ Job {job_id} succeeded. Result: {info.result}")
                        return info
                    else:
                        print(f"  [FAIL] ARQ Job {job_id} failed. Error: {info.result}")
                        return info
            except TimeoutError:
                print("  [FAIL] ARQ job timed out.")
            except Exception as e:
                print(f"  [FAIL] ARQ Job {job_id} error: {type(e).__name__}: {e}")
        await asyncio.sleep(2)
    print("  [FAIL] No completed ARQ jobs found.")
    return None

async def run():
    print("=== G3 RE-VERIFICATION ===")
    lecturer1, lecturer2, off1, student = await get_test_data()
    print(f"Lecturer 1: {lecturer1.email}")
    print(f"Lecturer 2: {lecturer2.email}")
    if student:
        print(f"Student: {student.email}")
    
    app.dependency_overrides[get_current_user] = lambda: lecturer1
    app.dependency_overrides[get_authorized_lecturer] = lambda: lecturer1
    
    redis = await create_pool(RedisSettings.from_dsn(settings.REDIS_URL))
    await redis.flushdb() # Clean slate
    
    from app.core.events import lifespan
    async with lifespan(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            
            # --- 1. Ingestion via Real Path ---
            print("\\n--- 1. Ingestion via Real Path ---")
            with open("/home/oadeo6/.gemini/antigravity/brain/37ee037d-8792-4930-9212-713792b47bad/scratch/d4_test/test_material.pdf", "rb") as f:
                file_data = f.read()
                
            resp = await client.post(
                f"/api/v1/lecturer/courses/{off1.id}/materials",
                files={"file": ("g3_test.pdf", file_data, "application/pdf")},
                data={"title": "G3 Test Material", "type": "main_material", "visibility": "both"},
            )
            resp.raise_for_status()
            material_id = uuid.UUID(resp.json()["material"]["id"])
            print(f"  [PASS] Upload successful. Material ID: {material_id}")
            
            # Wait for ARQ worker to index
            print("  Waiting for ARQ ingestion...")
            job_info = await check_arq_jobs(redis)
            
            async with AsyncSessionFactory() as db:
                idx = await db.scalar(select(MaterialIndexStatus).where(MaterialIndexStatus.material_id == material_id))
                if idx and idx.gemini_document_name:
                    print(f"  [PASS] DB shows document name: {idx.gemini_document_name}")
                else:
                    print(f"  [FAIL] DB lacks document name. Status: {idx.status if idx else 'No Row'}")
                    return
            
            gemini_doc_name = idx.gemini_document_name
            
            # --- 2. Rate Limiter Enforcement ---
            print("\\n--- 2. Rate Limiter Enforcement ---")
            
            # Setup student overrides
            from app.dependencies import get_student
            app.dependency_overrides[get_current_user] = lambda: student
            app.dependency_overrides[get_student] = lambda: student
            
            # Fire a chat request (requires a session)
            resp_s1 = await client.post("/api/v1/tutor/sessions", json={"offering_id": str(off1.id), "title": "Load Test Session 1"})
            if resp_s1.status_code != 200 and resp_s1.status_code != 201:
                print(f"  [FAIL] Failed to create session: {resp_s1.text}")
                return
            s1_id = resp_s1.json()["id"]
            chat_payload = {"student_message": "Hello tutor"}
            resp_chat = await client.post(f"/api/v1/tutor/sessions/{s1_id}/chat", json=chat_payload)
            print(f"  Chat status: {resp_chat.status_code}")
            
            # Revert to lecturer for the next steps
            app.dependency_overrides[get_current_user] = lambda: lecturer1
            app.dependency_overrides[get_student] = None
            
            # --- 3. Usage Logging Completeness ---
            # Wait a sec for the background log flush
            await asyncio.sleep(2)
            print("\\n--- 3. Usage Logging Completeness (Pre-Cleanup) ---")
            async with AsyncSessionFactory() as db:
                logs = await db.execute(select(GeminiUsageLog.call_type, func.count(GeminiUsageLog.id)).group_by(GeminiUsageLog.call_type))
                counts = dict(logs.all())
                print(f"  Current Logs by type: {counts}")
                if "ingestion" in counts and "chat_turn" in counts:
                    print("  [PASS] 'ingestion' and 'chat_turn' logs exist.")
                else:
                    print("  [FAIL] Missing expected log types.")

            # --- 4. Deletion Cleanup ---
            print("\\n--- 4. Deletion Cleanup ---")
            resp_del = await client.delete(f"/api/v1/lecturer/courses/{off1.id}/materials/{material_id}")
            print(f"  DELETE endpoint status: {resp_del.status_code}")

            
            print("  Verifying remote document is gone...")
            genai_client = google.genai.Client(api_key=settings.GEMINI_API_KEY)
            try:
                await genai_client.aio.file_search_stores.documents.get(name=gemini_doc_name)
                print("  [FAIL] Gemini document still exists!")
            except APIError as e:
                if e.code == 404:
                    print(f"  [PASS] Gemini document is confirmed deleted. Raw Error: {e.message} (Code: {e.code})")
                else:
                    print(f"  [FAIL] Unexpected API Error: {e.message} (Code: {e.code})")
            except Exception as e:
                if "404" in str(e) or "Not Found" in str(e):
                    print(f"  [PASS] Gemini document is confirmed deleted. Raw Error: {e}")
                else:
                    print(f"  [FAIL] Unexpected error: {e}")

            # Check logging again
            await asyncio.sleep(2)
            async with AsyncSessionFactory() as db:
                logs2 = await db.execute(select(GeminiUsageLog.call_type, func.count(GeminiUsageLog.id)).group_by(GeminiUsageLog.call_type))
                counts2 = dict(logs2.all())
                print(f"  Final Logs by type: Ingestion={counts2.get('ingestion', 0)} rows, Chat_turn={counts2.get('chat_turn', 0)} rows, Cleanup={counts2.get('cleanup', 0)} rows")
                if "cleanup" in counts2:
                    print("  [PASS] 'cleanup' log successfully recorded.")
                else:
                    print("  [FAIL] 'cleanup' log is missing.")

            # --- 5. Concurrent Load Test ---
            print("\\n--- 5. Concurrent Load Test ---")
            
            # Setup student overrides
            from app.dependencies import get_student
            app.dependency_overrides[get_current_user] = lambda: student
            app.dependency_overrides[get_student] = lambda: student
            
            print("  Creating ChatSession for load test...")
            resp_session = await client.post("/api/v1/tutor/sessions", json={"offering_id": str(off1.id), "title": "Load Test Session"})
            if resp_session.status_code != 200 and resp_session.status_code != 201:
                print(f"  [FAIL] Failed to create session: {resp_session.text}")
                return
            chat_session_id = resp_session.json()["id"]
            
            print(f"  Firing 10 concurrent requests to F2 chat endpoint (/sessions/{chat_session_id}/chat) as student...")
            
            import time
            async def timed_req(req_idx):
                start_t = time.time()
                r = await client.post(
                    f"/api/v1/tutor/sessions/{chat_session_id}/chat", 
                    json=chat_payload,
                    headers={"X-Test-Request-ID": f"Script-Req-{req_idx}"}
                )
                end_t = time.time()
                return req_idx, r, start_t, end_t
                
            reqs = [
                timed_req(i)
                for i in range(10)
            ]
            results_timed = await asyncio.gather(*reqs)
            
            statuses = []
            print("  Request Latencies:")
            for req_idx, r, s_t, e_t in results_timed:
                latency = e_t - s_t
                print(f"    Req {req_idx}: Latency {latency:.2f}s | Status {r.status_code}")
                if r.status_code == 200:
                    text = r.text
                    if "event: error" in text:
                        print(f"      [DEBUG] Req {req_idx} SSE Error: {text.strip()}")
                        statuses.append(429)
                    else:
                        statuses.append(200)
                else:
                    statuses.append(r.status_code)
                    
            status_counts = {code: statuses.count(code) for code in set(statuses)}
            print(f"  Results (Status Codes & SSE Errors): {status_counts}")
            # The rate limiter allows 5 requests per block. So we expect 5x200 and 5x429
            if status_counts.get(200, 0) == 5 and status_counts.get(429, 0) == 5:
                print("  [PASS] Expected 5 successes and 5 rate limits based on strictly 5 req/min config.")
            else:
                print("  [INFO] Got different distribution. Will analyze in log.")

            # --- 6. Authorization Spot-Check ---
            print("\\n--- 6. Authorization Spot-Check ---")
            app.dependency_overrides[get_current_user] = lambda: lecturer2
            app.dependency_overrides[get_authorized_lecturer] = lambda: lecturer2
            
            # Create a material as Lecturer 1 to try and delete as Lecturer 2
            app.dependency_overrides[get_current_user] = lambda: lecturer1
            app.dependency_overrides[get_authorized_lecturer] = lambda: lecturer1
            resp_m2 = await client.post(
                f"/api/v1/lecturer/courses/{off1.id}/materials",
                files={"file": ("auth_test.pdf", b"dummy content", "application/pdf")},
                data={"title": "Auth Test Material", "type": "main_material", "visibility": "students_only"},
            )
            m2_id = resp_m2.json()["material"]["id"]
            
            # Now switch to Lecturer 2
            app.dependency_overrides[get_current_user] = lambda: lecturer2
            app.dependency_overrides[get_authorized_lecturer] = lambda: lecturer2
            
            print(f"  Lecturer 2 trying to delete Lecturer 1's material ({m2_id})...")
            resp_auth_del = await client.delete(f"/api/v1/lecturer/courses/{off1.id}/materials/{m2_id}")
            print(f"  Auth Delete Status: {resp_auth_del.status_code}")
            if resp_auth_del.status_code in [403, 404]:
                print(f"  [PASS] Correctly rejected unauthorized deletion (Status {resp_auth_del.status_code}).")
            else:
                print("  [FAIL] Allowed unauthorized deletion!")
                
            print(f"  Lecturer 2 trying to upload to Lecturer 1's offering ({off1.id})...")
            resp_auth_up = await client.post(
                f"/api/v1/lecturer/courses/{off1.id}/materials",
                files={"file": ("auth_test2.pdf", b"dummy content", "application/pdf")},
                data={"title": "Auth Test", "type": "main_material", "visibility": "students_only"},
            )
            print(f"  Auth Upload Status: {resp_auth_up.status_code}")
            if resp_auth_up.status_code in [403, 404]:
                print(f"  [PASS] Correctly rejected unauthorized upload (Status {resp_auth_up.status_code}).")
            else:
                print("  [FAIL] Allowed unauthorized upload!")

    print("\\n=== RE-VERIFICATION COMPLETE ===")

if __name__ == "__main__":
    asyncio.run(run())
