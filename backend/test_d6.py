import asyncio
from app.config import settings
from google.genai import Client

async def run_d6():
    client = Client(api_key=settings.GEMINI_API_KEY)
    
    print("Checking existing file search stores...")
    stores = []
    for s in await client.aio.file_search_stores.list():
        stores.append(s)
    
    print(f"Current stores: {len(stores)}")
    
    print("Attempting to create stores until limit is hit...")
    created = []
    try:
        # Create up to 150 stores to test a limit like 100
        for i in range(150):
            store = await client.aio.file_search_stores.create(config={'display_name': f'test_limit_{i}'})
            created.append(store.name)
            if i % 10 == 0:
                print(f"Created {i} stores...")
    except Exception as e:
        print(f"Limit hit after creating {len(created)} additional stores.")
        print(f"Error: {e}")
    finally:
        print("Cleaning up created stores...")
        for name in created:
            await client.aio.file_search_stores.delete(name=name)
        print("Cleanup complete.")

if __name__ == "__main__":
    asyncio.run(run_d6())
