import asyncio
import uuid
from sqlalchemy import select
from app.core.database import AsyncSessionFactory
from app.models.tutor import GeminiUsageLog
from app.workers.tasks import ingest_material_task

async def verify_ingestion_wiring():
    print("--- Verifying Ingestion Rate Limiter Wiring ---")
    
    # Bypass auth and setup a fake ARQ context
    from scripts.g3_pilot_check import get_or_create_offering
    from app.models.material import Material
    from app.models.user import User
    
    ctx = {
        "session_factory": AsyncSessionFactory
    }
    
    async with AsyncSessionFactory() as db:
        c_session, o_session = await get_or_create_offering(db, with_outline=True)
        user = await db.scalar(select(User).limit(1))
        
        # Make a dummy material
        mat = Material(
            offering_id=o_session.id,
            uploaded_by=user.id,
            title="b3_ingestion_test.txt",
            type="main_material",
            file_url="s3://fake/url",
            visibility="ai_only" # needed to trigger ingestion
        )
        db.add(mat)
        await db.commit()
        await db.refresh(mat)
        
        mat_id = str(mat.id)
        
    print("Material created. Running ingest_material_task...")
    try:
        await ingest_material_task(ctx, mat_id)
        print("Task executed without raising errors.")
    except Exception as e:
        print(f"Task failed: {type(e).__name__}: {e}")
        
if __name__ == "__main__":
    asyncio.run(verify_ingestion_wiring())
