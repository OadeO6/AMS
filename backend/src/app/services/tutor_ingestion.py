import os
import uuid
import tempfile
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.exc import IntegrityError

from app.models.tutor import CourseFileSearchStore, MaterialIndexStatus
from app.models.material import Material
from app.services.gemini_wrapper import GeminiClientWrapper
from app.services.storage import storage_service

class TutorIngestionService:
    def __init__(self, session: AsyncSession, wrapper: GeminiClientWrapper):
        self.session = session
        self.wrapper = wrapper

    async def provision_file_search_store(self, offering_id: uuid.UUID) -> str:
        """D1: Idempotent provisioning of a Gemini File Search store for a course offering."""
        # Check if exists
        result = await self.session.execute(
            select(CourseFileSearchStore).where(CourseFileSearchStore.offering_id == offering_id)
        )
        existing = result.scalar_one_or_none()
        if existing:
            return existing.gemini_store_name
            
        # Create new store
        store_display_name = f"course_store_{offering_id}"
        store_name = await self.wrapper.create_file_search_store(
            db=self.session,
            display_name=store_display_name,
            call_type="ingestion",
        )
        
        # Persist
        new_store = CourseFileSearchStore(
            offering_id=offering_id,
            gemini_store_name=store_name
        )
        self.session.add(new_store)
        try:
            await self.session.flush()
            return store_name
        except IntegrityError:
            # Another worker beat us to it, rollback the insert and fetch the existing store
            await self.session.rollback()
            result = await self.session.execute(
                select(CourseFileSearchStore).where(CourseFileSearchStore.offering_id == offering_id)
            )
            return result.scalar_one().gemini_store_name

    async def ingest_material(self, material_id: uuid.UUID) -> None:
        """D2/D3: Core logic for ingestion/reindexing a material."""
        result = await self.session.execute(select(Material).where(Material.id == material_id))
        material = result.scalar_one_or_none()
        if not material:
            return
            
        # D2: Skip if visibility is students_only
        if material.visibility not in ("ai_only", "both"):
            return
            
        # Get or create index status
        status_res = await self.session.execute(
            select(MaterialIndexStatus).where(MaterialIndexStatus.material_id == material_id)
        )
        status_record = status_res.scalar_one_or_none()
        
        if not status_record:
            status_record = MaterialIndexStatus(
                material_id=material_id,
                offering_id=material.offering_id,
                source_url=material.file_url,
                status="pending"
            )
            self.session.add(status_record)
            await self.session.flush()

        # D3: Delete old document if reindexing
        if status_record.status == "stale_needs_reindex" and status_record.gemini_document_name:
            try:
                await self.wrapper.delete_file(
                    db=self.session,
                    file_name=status_record.gemini_document_name,
                    call_type="ingestion"
                )
            except Exception:
                # If it's already deleted or 404, we can ignore
                pass

        try:
            # Provision store (D1)
            store_name = await self.provision_file_search_store(material.offering_id)
            
            # Download file from storage to temp file
            _, ext = os.path.splitext(material.file_url)
            ext = ext.lower() if ext else ".tmp"
            
            with tempfile.NamedTemporaryFile(delete=False, suffix=ext) as tmp:
                tmp_path = tmp.name
                
            try:
                await storage_service.download_file_to_path(material.file_url, tmp_path)
                
                upload_path = tmp_path
                
                # Convert unsupported files to Markdown
                if ext in [".docx", ".doc", ".pptx", ".ppt", ".xlsx", ".xls"]:
                    from markitdown import MarkItDown
                    md = MarkItDown()
                    result = md.convert(tmp_path)
                    
                    # Create a new temp file for the markdown output
                    with tempfile.NamedTemporaryFile(delete=False, suffix=".md", mode="w") as md_tmp:
                        md_tmp.write(f"Source: {material.title}\n\n{result.text_content}")
                        upload_path = md_tmp.name
                
                # Upload to Gemini and add to store
                custom_metadata = [{"key": "material_type", "string_value": material.type}]
                gemini_filename = await self.wrapper.upload_file_to_store(
                    db=self.session,
                    file_path=upload_path,
                    display_name=f"{material.title} ({material.id})",
                    store_name=store_name,
                    call_type="ingestion",
                    custom_metadata=custom_metadata
                )
                # Update status
                status_record.gemini_document_name = gemini_filename
                status_record.status = "indexed"
                status_record.last_indexed_at = datetime.now(timezone.utc)
                status_record.error = None
                
                # Update material model as well so API responses reflect the status
                material.indexed = True
                material.indexed_at = status_record.last_indexed_at
                
            finally:
                if os.path.exists(tmp_path):
                    os.unlink(tmp_path)
                if 'upload_path' in locals() and upload_path != tmp_path and os.path.exists(upload_path):
                    os.unlink(upload_path)
                    
            await self.session.commit()
            
        except Exception as e:
            # Handle failure
            status_record.status = "failed"
            status_record.error = str(e)
            material.indexed = False
            # We commit the failure state so we know it failed
            await self.session.commit()

    async def unindex_material(self, material_id: uuid.UUID) -> None:
        """Un-index a material from Gemini File Search Store."""
        result = await self.session.execute(select(Material).where(Material.id == material_id))
        material = result.scalar_one_or_none()
        if not material:
            return
            
        status_res = await self.session.execute(
            select(MaterialIndexStatus).where(MaterialIndexStatus.material_id == material_id)
        )
        status_record = status_res.scalar_one_or_none()
        
        if not status_record:
            return
            
        if status_record.gemini_document_name:
            try:
                await self.wrapper.delete_file(
                    db=self.session,
                    file_name=status_record.gemini_document_name,
                    call_type="ingestion"
                )
            except Exception as e:
                # If we fail to delete from Gemini, we'll still reset local state but log it
                import structlog
                structlog.get_logger().warning(
                    "failed_to_delete_gemini_file", 
                    material_id=str(material_id), 
                    error=str(e)
                )

        # Delete the status record entirely or just reset it? 
        # Better to delete it, so if it's re-indexed later it starts fresh.
        await self.session.delete(status_record)
        
        material.indexed = False
        material.indexed_at = None
        
        await self.session.commit()
