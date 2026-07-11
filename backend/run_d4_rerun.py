import asyncio
import uuid
import os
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
    results = {}
    for filename, query in files.items():
        print(f"\n--- Testing {filename} ---")
        path = f"/home/oadeo6/.gemini/antigravity/brain/37ee037d-8792-4930-9212-713792b47bad/scratch/d4_test/{filename}"
        
        async with session_factory() as session:
            # Create a dummy course offering just to satisfy FKs
            from sqlalchemy import select
            offering = (await session.execute(select(CourseOffering).limit(1))).scalar_one_or_none()
            if not offering:
                print("No course offering found, aborting.")
                return
                
            # Upload to S3
            with open(path, "rb") as f:
                s3_key = await storage_service.upload_file(f, filename)
                
            # Create DB material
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
                error_msg = status_record.error if status_record else 'No record'
                print(f"  FAILED: Indexing failed. Error: {error_msg}")
                results[filename] = {"status": "FAILED", "reason": f"Ingestion error: {error_msg}"}
                continue
            
            store_name = await svc.provision_file_search_store(offering.id)
            print(f"  Indexed successfully. Store: {store_name}, Document: {status_record.gemini_document_name}")
            
            # Verify retrieval
            print("  Verifying retrieval...")
            context = FullHistoryContext(history=[], student_message=query)
            
            response_text = ""
            try:
                # We use _execute_with_tracking to maintain the Epic B chokepoint 
                # instead of generate_chat_turn because generate_chat_turn currently has SDK validation bugs.
                tool = types.Tool(file_search=types.FileSearch(file_search_store_names=[store_name]))
                response = await wrapper._execute_with_tracking(
                    session, "chat_turn", 1, None,
                    wrapper.client.aio.models.generate_content,
                    model=wrapper.model_id,
                    contents=query,
                    config=types.GenerateContentConfig(
                        system_instruction="Answer the user's question using the provided file search tool. Be concise. If the answer is not in the text, say 'I don't know'.",
                        tools=[tool]
                    )
                )
                
                if response and response.text:
                    response_text = response.text
                
                print(f"  Query: {query}")
                print(f"  Response: {response_text.strip()}")
                results[filename] = {"status": "SUCCESS", "response": response_text.strip(), "query": query}
            except Exception as e:
                print(f"  FAILED: Retrieval error: {e}")
                results[filename] = {"status": "FAILED", "reason": f"Retrieval error: {e}"}

    print("\n--- SUMMARY ---")
    for filename, result in results.items():
        print(f"{filename}: {result['status']}")
        if result['status'] == 'SUCCESS':
            print(f"  Q: {result['query']}")
            print(f"  A: {result['response']}")
        else:
            print(f"  Reason: {result['reason']}")
            
    # Check GeminiUsageLog
    async with session_factory() as session:
        from sqlalchemy import select, func
        count = (await session.execute(select(func.count()).where(GeminiUsageLog.call_type == 'ingestion'))).scalar()
        print(f"\nTotal 'ingestion' calls logged in GeminiUsageLog: {count}")

if __name__ == "__main__":
    asyncio.run(run_d4_tests())
