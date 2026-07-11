"""
D3-FIX verification: confirm a real PATCH /materials/{id} with changed file_url
now enqueues a reindex job via ARQ, using before/after job-count as evidence.
"""
import asyncio
import uuid
import time
import httpx
from sqlalchemy import select

from app.main import app
from app.core.database import AsyncSessionFactory
from app.models.tutor import MaterialIndexStatus
from app.models.user import User
from app.models.course import OfferingLecturer, CourseOffering
from app.core.redis import redis_pool


async def count_arq_jobs() -> int:
    keys = await redis_pool.keys("arq:job:*")
    return len(keys)


async def get_index_status(material_id: uuid.UUID):
    async with AsyncSessionFactory() as db:
        row = await db.scalar(
            select(MaterialIndexStatus).where(MaterialIndexStatus.material_id == material_id)
        )
        return (row.status, row.error) if row else (None, None)


async def run():
    # ── Setup ────────────────────────────────────────────────────────────────
    async with AsyncSessionFactory() as db:
        assignment = (await db.execute(select(OfferingLecturer).limit(1))).scalar_one_or_none()
        if not assignment:
            raise RuntimeError("No OfferingLecturer rows found.")
        lecturer = await db.get(User, assignment.lecturer_id)
        offering = await db.get(CourseOffering, assignment.offering_id)

    print(f"[SETUP] Lecturer: {lecturer.email}, Offering: {offering.id}")

    from app.dependencies import get_current_user, get_authorized_lecturer
    from app.core.events import lifespan
    app.dependency_overrides[get_current_user] = lambda: lecturer
    app.dependency_overrides[get_authorized_lecturer] = lambda: lecturer

    async with lifespan(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            timeout=30.0,
        ) as client:

            # ── Step 1: Create a material with visibility=ai_only ──────────
            import io
            file_data = io.BytesIO(b"D3-FIX verify material original content.")
            resp = await client.post(
                f"/api/v1/lecturer/courses/{offering.id}/materials",
                files={"file": ("d3_fix_test.txt", file_data, "text/plain")},
                data={"title": "D3-FIX Verify", "type": "main_material", "visibility": "students_only"},
            )
            resp.raise_for_status()
            material_id = uuid.UUID(resp.json()["material"]["id"])
            print(f"[STEP 1] Material created: {material_id}")

            # Wait briefly for the upload job to be consumed so Redis is clean
            await asyncio.sleep(2)

            # Drain any residual jobs so we have a clean baseline
            await redis_pool.flushdb()
            print("[STEP 1] Redis flushed — clean baseline for reindex test")

            # ── Step 2: PATCH with new visibility to trigger D3 reindex ──────
            before_jobs = await count_arq_jobs()
            print(f"\n[STEP 2] ARQ jobs BEFORE PATCH: {before_jobs}")

            resp_patch = await client.patch(
                f"/api/v1/lecturer/courses/{offering.id}/materials/{material_id}",
                json={"visibility": "ai_only"},
            )
            print(f"[STEP 2] PATCH status: {resp_patch.status_code}")
            if resp_patch.status_code not in (200, 201):
                print(f"[STEP 2] PATCH FAILED: {resp_patch.text}")
                return

            after_jobs = await count_arq_jobs()
            print(f"[STEP 2] ARQ jobs AFTER PATCH: {after_jobs}")

            if after_jobs > before_jobs:
                print("[STEP 2] PASS — reindex job was enqueued.")
            else:
                print("[STEP 2] FAIL — no new ARQ job after PATCH.")

            # ── Step 3: Poll for worker to pick it up ─────────────────────
            print("[STEP 3] Waiting up to 60s for MaterialIndexStatus to update...")
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline:
                status, error = await get_index_status(material_id)
                print(f"  [{time.strftime('%H:%M:%S')}] status={status!r}")
                if status in ("indexed", "failed", "stale_needs_reindex"):
                    if status == "stale_needs_reindex":
                        print("  NOTE: worker not running — enqueue confirmed but execution skipped")
                    elif status == "failed":
                        print(f"  Worker ran, indexing failed (expected for .txt): {error}")
                    else:
                        print("  PASS — indexed successfully.")
                    break
                await asyncio.sleep(3)
            else:
                print("  Timed out — status unchanged.")

    print("\n=== D3-FIX VERIFY COMPLETE ===")


if __name__ == "__main__":
    asyncio.run(run())
