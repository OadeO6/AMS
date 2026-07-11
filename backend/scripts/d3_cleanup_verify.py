"""
D3-CLEANUP verification: confirm a real DELETE /materials/{id} successfully
cleans up the remote Gemini File Search store document.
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
from app.config import settings

import google.genai
from google.genai.errors import APIError

async def get_index_status(material_id: uuid.UUID):
    async with AsyncSessionFactory() as db:
        row = await db.scalar(
            select(MaterialIndexStatus).where(MaterialIndexStatus.material_id == material_id)
        )
        return row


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
            with open("/home/oadeo6/.gemini/antigravity/brain/37ee037d-8792-4930-9212-713792b47bad/scratch/d4_test/test_material.pdf", "rb") as f:
                file_data = f.read()

            resp = await client.post(
                f"/api/v1/lecturer/courses/{offering.id}/materials",
                files={"file": ("d3_cleanup_test.pdf", file_data, "application/pdf")},
                data={"title": "D3-CLEANUP Verify", "type": "main_material", "visibility": "ai_only"},
            )
            resp.raise_for_status()
            material_id = uuid.UUID(resp.json()["material"]["id"])
            print(f"[STEP 1] Material created: {material_id}")

            # ── Step 2: Wait for it to be indexed ──────────────────────────
            print("[STEP 2] Waiting up to 60s for material to be indexed...")
            deadline = time.monotonic() + 60
            gemini_doc_name = None
            while time.monotonic() < deadline:
                status_row = await get_index_status(material_id)
                status = status_row.status if status_row else None
                print(f"  [{time.strftime('%H:%M:%S')}] status={status!r}")
                if status == "indexed":
                    gemini_doc_name = status_row.gemini_document_name
                    print(f"  [PASS] indexed successfully. Doc name: {gemini_doc_name}")
                    break
                elif status == "failed":
                    print(f"  [FAIL] indexing failed. Cannot test cleanup. Error: {status_row.error}")
                    return
                await asyncio.sleep(5)
            else:
                print("  [FAIL] Timed out waiting for indexing.")
                return

            # ── Step 3: Call DELETE on the material ────────────────────────
            print(f"\\n[STEP 3] Deleting material {material_id}...")
            resp_del = await client.delete(
                f"/api/v1/lecturer/courses/{offering.id}/materials/{material_id}"
            )
            print(f"  DELETE status: {resp_del.status_code}")
            if resp_del.status_code != 200:
                print(f"  [FAIL] DELETE failed: {resp_del.text}")
                return
            print("  [PASS] Material deleted from DB.")

            # ── Step 4: Verify remote Gemini Document is gone ──────────────
            print("\\n[STEP 4] Verifying remote Gemini document is gone...")
            genai_client = google.genai.Client(api_key=settings.GEMINI_API_KEY)
            try:
                # Attempt to get the document. If it's gone, it should raise an error.
                await genai_client.aio.file_search_stores.documents.get(name=gemini_doc_name)
                print("  [FAIL] Gemini document still exists!")
            except APIError as e:
                if e.code == 404:
                    print(f"  [PASS] Gemini document is confirmed deleted (404 Not Found).")
                else:
                    print(f"  [FAIL] Unexpected API Error: {e}")
            except Exception as e:
                if "404" in str(e) or "Not Found" in str(e):
                    print(f"  [PASS] Gemini document is confirmed deleted (404 Not Found): {e}")
                else:
                    print(f"  [FAIL] Unexpected error: {e}")


    print("\\n=== D3-CLEANUP VERIFY COMPLETE ===")

if __name__ == "__main__":
    asyncio.run(run())
