import asyncio
import os
from app.config import settings
from app.services.gemini_wrapper import GeminiClientWrapper
from google.genai import Client

class DummyRateLimiter:
    async def acquire(self, priority: int = 0) -> None:
        pass
    def report_result(self, status_code: int, headers: dict) -> None:
        pass

async def verify_fixes():
    print("Verifying B1 and D2 Fixes...")
    
    # B1-FIX verification
    # Construct wrapper and perform a list call
    wrapper = GeminiClientWrapper(
        api_key=settings.GEMINI_API_KEY,
        model_id=settings.GEMINI_MODEL,
        rate_limiter=DummyRateLimiter()
    )
    
    try:
        models = await wrapper.client.aio.models.list()
        model_names = [m.name for m in models]
        print("B1-FIX: Authentication verified! List of models fetched successfully.")
        print(f"Sample model: {model_names[0]}")
    except Exception as e:
        print("B1-FIX: FAILED.", type(e), e)
        return
        
    # D2-FIX verification
    # We will upload a file and attach it to a store via the new combined call
    store_name = ""
    try:
        from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
        engine = create_async_engine(settings.DATABASE_URL)
        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        
        async with session_factory() as db:
            store_name = await wrapper.create_file_search_store(
                db=db,
                display_name="d2_fix_verification_store",
                call_type="test"
            )
            print(f"D2-FIX: Store created -> {store_name}")
            
            with open("test_d2.txt", "w") as f:
                f.write("This is a test file for verifying D2-FIX.")
                
            print("D2-FIX: Uploading and importing file...")
            gemini_filename = await wrapper.upload_file_to_store(
                db=db,
                file_path="test_d2.txt",
                display_name="test_d2.txt",
                store_name=store_name,
                call_type="test"
            )
            
            print(f"D2-FIX: Import complete! Gemini Filename -> {gemini_filename}")
            
    except Exception as e:
        print("D2-FIX: FAILED.", type(e), e)
    finally:
        # Cleanup
        if os.path.exists("test_d2.txt"):
            os.unlink("test_d2.txt")
        if store_name:
            try:
                await wrapper.client.aio.file_search_stores.delete(name=store_name)
                print("D2-FIX: Cleanup complete.")
            except:
                pass

if __name__ == "__main__":
    asyncio.run(verify_fixes())
