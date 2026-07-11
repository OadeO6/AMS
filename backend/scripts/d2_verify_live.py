"""
D2-VERIFY-LIVE: Real upload chain verification.

This script drives the real upload endpoint via HTTP calls against a running
server's ASGI app — no direct internal function calls anywhere.

Tests:
  1. POST /api/v1/lecturer/courses/{id}/materials with visibility=ai_only
     -> Expects ARQ job enqueued; worker picks it up and indexes material.
  2. PATCH /api/v1/lecturer/courses/{id}/materials/{id} to change
     file_url (reindex trigger)
     -> Expects ARQ job enqueued; worker reindexes.

Evidence collected at each step:
  - HTTP response from the upload/update endpoint
  - ARQ job count in Redis before and after
  - MaterialIndexStatus row in DB before and after
"""
import asyncio
import io
import uuid
import time
import httpx
from sqlalchemy import select, func

from app.main import app
from app.core.database import AsyncSessionFactory
from app.models.tutor import MaterialIndexStatus
from app.models.user import User
from app.models.course import OfferingLecturer, CourseOffering, CourseRegistration
from app.core.redis import redis_pool


# ─── Auth helpers ─────────────────────────────────────────────────────────────

async def get_lecturer_and_offering():
    """Fetch the first lecturer and their first assigned offering from the DB."""
    async with AsyncSessionFactory() as db:
        # Find a lecturer who has an offering assignment
        row = await db.execute(
            select(OfferingLecturer).limit(1)
        )
        assignment = row.scalar_one_or_none()
        if not assignment:
            raise RuntimeError("No OfferingLecturer rows found — seed needed.")

        lecturer = await db.get(User, assignment.lecturer_id)
        offering = await db.get(CourseOffering, assignment.offering_id)
        return lecturer, offering


async def get_indexed_status(material_id: uuid.UUID) -> str | None:
    """Return the status field from MaterialIndexStatus for a given material."""
    async with AsyncSessionFactory() as db:
        row = await db.scalar(
            select(MaterialIndexStatus).where(
                MaterialIndexStatus.material_id == material_id
            )
        )
        return row.status if row else None


async def count_arq_jobs() -> int:
    """Count total ARQ job keys in Redis as a proxy for enqueued jobs."""
    keys = await redis_pool.keys("arq:job:*")
    return len(keys)


# ─── Main verification ────────────────────────────────────────────────────────

async def run():
    from app.dependencies import get_current_user, get_authorized_lecturer
    from app.core.events import lifespan

    lecturer, offering = await get_lecturer_and_offering()
    print(f"[SETUP] Lecturer: {lecturer.email}, Offering: {offering.id}")

    # Override auth dependency to inject real lecturer
    app.dependency_overrides[get_current_user] = lambda: lecturer
    app.dependency_overrides[get_authorized_lecturer] = lambda: lecturer

    async with lifespan(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            timeout=30.0
        ) as client:

            # ─ Step 1: Upload material with visibility=ai_only ──────────────
            print("\n=== STEP 1: UPLOAD MATERIAL (visibility=ai_only) ===")

            before_jobs = await count_arq_jobs()
            print(f"  ARQ jobs in Redis BEFORE upload: {before_jobs}")

            # Create a small in-memory text file to upload
            file_content = b"This is test study content for D2-VERIFY-LIVE ingestion test."
            file_data = io.BytesIO(file_content)

            resp_upload = await client.post(
                f"/api/v1/lecturer/courses/{offering.id}/materials",
                files={"file": ("d2_live_test.txt", file_data, "text/plain")},
                data={
                    "title": "D2 Live Verify Test",
                    "type": "main_material",
                    "visibility": "ai_only",
                },
            )

            print(f"  Upload response status: {resp_upload.status_code}")
            if resp_upload.status_code not in (200, 201):
                print(f"  UPLOAD FAILED: {resp_upload.text}")
                return

            material_id = uuid.UUID(resp_upload.json()["material"]["id"])
            print(f"  Material ID: {material_id}")

            after_jobs = await count_arq_jobs()
            print(f"  ARQ jobs in Redis AFTER upload: {after_jobs}")

            if after_jobs > before_jobs:
                print("  [PASS] Job enqueued — ARQ job count increased.")
            else:
                print("  [FAIL] No new ARQ job detected after upload!")

            # ─ Step 2: Poll for worker completion ───────────────────────────
            print("\n=== STEP 2: WAIT FOR WORKER COMPLETION ===")
            print("  Polling MaterialIndexStatus for up to 60 seconds...")

            deadline = time.monotonic() + 60
            final_status = None
            while time.monotonic() < deadline:
                final_status = await get_indexed_status(material_id)
                print(f"  [{time.strftime('%H:%M:%S')}] MaterialIndexStatus.status = {final_status!r}")
                if final_status in ("indexed", "failed"):
                    break
                await asyncio.sleep(3)

            if final_status == "indexed":
                print("  [PASS] Material is indexed — worker completed successfully.")
            elif final_status == "failed":
                # Get error detail
                async with AsyncSessionFactory() as db:
                    row = await db.scalar(
                        select(MaterialIndexStatus).where(
                            MaterialIndexStatus.material_id == material_id
                        )
                    )
                    print(f"  [FAIL] Worker ran but indexing failed. Error: {row.error if row else 'N/A'}")
            else:
                print(f"  [FAIL] Timed out — status still {final_status!r} after 60s.")

            # ─ Step 3: Update material file_url to trigger reindex ──────────
            print("\n=== STEP 3: UPDATE MATERIAL FILE_URL (D3 reindex trigger) ===")

            before_jobs2 = await count_arq_jobs()
            print(f"  ARQ jobs in Redis BEFORE update: {before_jobs2}")

            resp_update = await client.patch(
                f"/api/v1/lecturer/courses/{offering.id}/materials/{material_id}",
                json={"file_url": "dummy-updated-key/d2_live_reindex.txt"},
            )

            print(f"  Update response status: {resp_update.status_code}")
            if resp_update.status_code not in (200, 201):
                print(f"  UPDATE FAILED: {resp_update.text}")
            else:
                after_jobs2 = await count_arq_jobs()
                print(f"  ARQ jobs in Redis AFTER update: {after_jobs2}")

                if after_jobs2 > before_jobs2:
                    print("  [PASS] Reindex job enqueued — ARQ job count increased.")
                else:
                    print("  [FAIL] No new ARQ job detected after update!")

                # Poll again for reindex
                print("  Polling for reindex completion (up to 60s)...")
                deadline2 = time.monotonic() + 60
                reindex_status = None
                while time.monotonic() < deadline2:
                    reindex_status = await get_indexed_status(material_id)
                    print(f"  [{time.strftime('%H:%M:%S')}] MaterialIndexStatus.status = {reindex_status!r}")
                    if reindex_status in ("indexed", "failed"):
                        break
                    await asyncio.sleep(3)

                if reindex_status == "indexed":
                    print("  [PASS] Reindex completed successfully.")
                elif reindex_status == "failed":
                    async with AsyncSessionFactory() as db:
                        row = await db.scalar(
                            select(MaterialIndexStatus).where(
                                MaterialIndexStatus.material_id == material_id
                            )
                        )
                        print(f"  [FAIL] Reindex failed. Error: {row.error if row else 'N/A'}")
                else:
                    print(f"  [FAIL] Reindex timed out — status still {reindex_status!r}.")

    print("\n=== D2-VERIFY-LIVE COMPLETE ===")


if __name__ == "__main__":
    asyncio.run(run())
