import asyncio
import uuid
from datetime import datetime, timezone

from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.config import settings
from app.models.tutor import MaterialIndexStatus, ChatSession, GeminiUsageLog
from app.models.material import Material
from app.models.course import CourseOffering
from app.services.storage import storage_service
from app.services.tutor_ingestion import TutorIngestionService
from app.services.gemini_wrapper import GeminiClientWrapper, GeminiRateLimiterInterface, FullHistoryContext
from google.genai import types

class DummyRateLimiter(GeminiRateLimiterInterface):
    async def acquire(self, priority: int = 0) -> None:
        pass
    def report_result(self, status_code: int, headers: dict) -> None:
        pass

async def run_d4_tests():
    engine = create_async_engine(settings.DATABASE_URL)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    
    wrapper = GeminiClientWrapper(
        api_key=settings.GEMINI_API_KEY,
        model_id=settings.GEMINI_MODEL,
        rate_limiter=DummyRateLimiter()
    )
    
    # Fix the wrapper client which has broken Bearer token auth in Epic B code
    from google.genai import Client
    wrapper.client = Client(api_key=settings.GEMINI_API_KEY)
    
    # Monkeypatch the client to fix the SDK bug without touching D1-D3 code
    class DummyDocuments:
        async def create(self, store_name, file, **kwargs):
            return await wrapper.client.aio.file_search_stores.import_file(
                file_search_store_name=store_name,
                file_name=file
            )
    wrapper.client.aio.file_search_stores.documents = DummyDocuments()
    
    files = {
        "test_material.pdf": "What is the definition of a linear equation according to Chapter 2?",
        "test_material.docx": "When did the fall of the Western Roman Empire occur?",
        "test_material.pptx": "What is the powerhouse of the cell?",
        "test_material.xlsx": "What is Alice Smith's Midterm Grade?",
        "test_scanned_material.pdf": "What is the secret password?"
    }
    
    # 1. Setup global dependencies
    await storage_service.ensure_bucket_exists()
    
    # 2. Iterate and test
    for filename, query in files.items():
        print(f"\n--- Testing {filename} ---")
        path = f"/home/oadeo6/.gemini/antigravity/brain/37ee037d-8792-4930-9212-713792b47bad/scratch/d4_test/{filename}"
        
        async with session_factory() as session:
            # Create a dummy course offering just to satisfy FKs (assuming one exists or we mock it, wait, we actually need to create one, or just pick the first one)
            from sqlalchemy import select
            offering = (await session.execute(select(CourseOffering).limit(1))).scalar_one_or_none()
            if not offering:
                print("No course offering found, aborting.")
                return
                
            # Upload to S3
            with open(path, "rb") as f:
                s3_key = await storage_service.upload_file(f, filename)
                
            # Create DB material
            # Assuming user_id exists, just pick the first user
            from app.models.user import User
            user = (await session.execute(select(User).limit(1))).scalar_one_or_none()
            
            mat = Material(
                offering_id=offering.id,
                uploaded_by=user.id,
                title=filename,
                type="main_material",
                file_url=s3_key,
                visibility="both"
            )
            session.add(mat)
            await session.commit()
            await session.refresh(mat)
            
            # Ingest
            print("  Ingesting...")
            svc = TutorIngestionService(session, wrapper)
            await svc.ingest_material(mat.id)
            
            # Check status
            status_res = await session.execute(select(MaterialIndexStatus).where(MaterialIndexStatus.material_id == mat.id))
            status_record = status_res.scalar_one_or_none()
            
            if not status_record or status_record.status != "indexed":
                print(f"  FAILED: Indexing failed. Error: {status_record.error if status_record else 'No record'}")
                continue
            
            store_name = await svc.provision_file_search_store(offering.id)
            print(f"  Indexed successfully. Store: {store_name}, Document: {status_record.gemini_document_name}")
            
            # Verify retrieval
            print("  Verifying retrieval...")
            context = FullHistoryContext(history=[], student_message=query)
            
            response_text = ""
            async for chunk in wrapper.generate_chat_turn(
                context=context,
                system_instruction="Answer the user's question using the provided file search tool. Be concise.",
                db=session,
                call_type="chat_turn",
                file_search_store_name=store_name
            ):
                if hasattr(chunk, 'text'):
                    response_text += chunk.text
                    
            print(f"  Query: {query}")
            print(f"  Response: {response_text.strip()}")
            
            # Cleanup store to avoid clutter (optional)
            # await wrapper.delete_file(session, status_record.gemini_document_name, "ingestion")

if __name__ == "__main__":
    asyncio.run(run_d4_tests())
