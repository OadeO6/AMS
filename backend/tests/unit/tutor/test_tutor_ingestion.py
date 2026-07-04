import asyncio
import uuid
import pytest
from unittest.mock import AsyncMock, patch

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.exc import IntegrityError

from app.models.tutor import CourseFileSearchStore, MaterialIndexStatus
from app.models.material import Material
from app.services.tutor_ingestion import TutorIngestionService

class MockWrapper:
    def __init__(self):
        self.stores = []
        self.files_uploaded = []
        self.files_deleted = []
        self.fail_upload = False

    async def create_file_search_store(self, db, display_name, call_type, session_id=None):
        self.stores.append(display_name)
        return f"store_name_{len(self.stores)}"

    async def upload_file_to_store(self, db, file_path, display_name, store_name, call_type, session_id=None):
        if self.fail_upload:
            raise RuntimeError("Simulated upload failure")
        self.files_uploaded.append((file_path, display_name, store_name))
        return f"gemini_file_{len(self.files_uploaded)}"

    async def delete_file(self, db, file_name, call_type, session_id=None):
        self.files_deleted.append(file_name)

class MockDB:
    def __init__(self):
        self.objects = {}
        self.added = []
        self.fail_flush = False
        
    async def execute(self, stmt):
        class MockResult:
            def __init__(self, data):
                self.data = data
            def scalar_one_or_none(self):
                return self.data[0] if self.data else None
            def scalar_one(self):
                return self.data[0]
        
        stmt_str = str(stmt).lower()
        if "tutor_course_file_search_stores" in stmt_str:
            return MockResult([self.objects.get('store')]) if 'store' in self.objects else MockResult([])
        if "materials" in stmt_str and "tutor" not in stmt_str:
            return MockResult([self.objects.get('material')]) if 'material' in self.objects else MockResult([])
        if "tutor_material_index_status" in stmt_str:
            return MockResult([self.objects.get('status')]) if 'status' in self.objects else MockResult([])
        return MockResult([])

    def add(self, obj):
        self.added.append(obj)
        if isinstance(obj, CourseFileSearchStore):
            self.objects['store'] = obj
        elif isinstance(obj, MaterialIndexStatus):
            self.objects['status'] = obj

    async def flush(self):
        if self.fail_flush:
            self.fail_flush = False
            raise IntegrityError("Simulated race condition", params={}, orig=Exception())
            
    async def commit(self):
        pass
        
    async def rollback(self):
        # When rollback happens, we simulate another worker inserted it
        pass


@pytest.mark.asyncio
async def test_provision_file_search_store_creates_new():
    db = MockDB()
    wrapper = MockWrapper()
    svc = TutorIngestionService(db, wrapper)
    
    offering_id = uuid.uuid4()
    store_name = await svc.provision_file_search_store(offering_id)
    
    assert store_name == "store_name_1"
    assert len(wrapper.stores) == 1
    assert "store" in db.objects

@pytest.mark.asyncio
async def test_provision_file_search_store_idempotent():
    db = MockDB()
    existing_store = CourseFileSearchStore(
        offering_id=uuid.uuid4(),
        gemini_store_name="existing_store_name"
    )
    db.objects['store'] = existing_store
    
    wrapper = MockWrapper()
    svc = TutorIngestionService(db, wrapper)
    
    store_name = await svc.provision_file_search_store(existing_store.offering_id)
    
    assert store_name == "existing_store_name"
    assert len(wrapper.stores) == 0  # Should not create again

@pytest.mark.asyncio
async def test_provision_file_search_store_race_condition():
    db = MockDB()
    db.fail_flush = True
    wrapper = MockWrapper()
    svc = TutorIngestionService(db, wrapper)
    
    offering_id = uuid.uuid4()
    
    # We need to simulate that after the flush fails (IntegrityError),
    # the subsequent select returns the store that the other worker added.
    # In MockDB, when flush fails, the object was still added to self.objects['store']
    # which simulates the other worker's insert correctly for this basic mock.
    
    store_name = await svc.provision_file_search_store(offering_id)
    assert store_name == "store_name_1"
    assert len(wrapper.stores) == 1

@pytest.mark.asyncio
async def test_ingest_material_skips_students_only():
    db = MockDB()
    mat = Material(id=uuid.uuid4(), offering_id=uuid.uuid4(), visibility="students_only", file_url="s3://url")
    db.objects['material'] = mat
    
    wrapper = MockWrapper()
    svc = TutorIngestionService(db, wrapper)
    
    await svc.ingest_material(mat.id)
    
    assert len(wrapper.stores) == 0
    assert len(wrapper.files_uploaded) == 0

@pytest.mark.asyncio
@patch('app.services.tutor_ingestion.storage_service.download_file_to_path', new_callable=AsyncMock)
async def test_ingest_material_success(mock_download):
    db = MockDB()
    mat = Material(id=uuid.uuid4(), offering_id=uuid.uuid4(), title="Test", visibility="ai_only", file_url="s3://url")
    db.objects['material'] = mat
    
    wrapper = MockWrapper()
    svc = TutorIngestionService(db, wrapper)
    
    await svc.ingest_material(mat.id)
    
    status_record = db.objects.get('status')
    assert status_record is not None
    assert status_record.status == "indexed"
    assert status_record.gemini_document_name == "gemini_file_1"
    assert len(wrapper.files_uploaded) == 1
    mock_download.assert_called_once()

@pytest.mark.asyncio
@patch('app.services.tutor_ingestion.storage_service.download_file_to_path', new_callable=AsyncMock)
async def test_ingest_material_failure(mock_download):
    db = MockDB()
    mat = Material(id=uuid.uuid4(), offering_id=uuid.uuid4(), title="Test", visibility="both", file_url="s3://url")
    db.objects['material'] = mat
    
    wrapper = MockWrapper()
    wrapper.fail_upload = True
    svc = TutorIngestionService(db, wrapper)
    
    await svc.ingest_material(mat.id)
    
    status_record = db.objects.get('status')
    assert status_record is not None
    assert status_record.status == "failed"
    assert "Simulated upload failure" in status_record.error

@pytest.mark.asyncio
@patch('app.services.tutor_ingestion.storage_service.download_file_to_path', new_callable=AsyncMock)
async def test_ingest_material_reindex(mock_download):
    db = MockDB()
    mat = Material(id=uuid.uuid4(), offering_id=uuid.uuid4(), title="Test", visibility="both", file_url="s3://url")
    db.objects['material'] = mat
    
    status_record = MaterialIndexStatus(
        material_id=mat.id,
        offering_id=mat.offering_id,
        source_url=mat.file_url,
        status="stale_needs_reindex",
        gemini_document_name="old_gemini_file_doc"
    )
    db.objects['status'] = status_record
    
    wrapper = MockWrapper()
    svc = TutorIngestionService(db, wrapper)
    
    await svc.ingest_material(mat.id)
    
    assert "old_gemini_file_doc" in wrapper.files_deleted
    assert status_record.status == "indexed"
    assert status_record.gemini_document_name == "gemini_file_1"
