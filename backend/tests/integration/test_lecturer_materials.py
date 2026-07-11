import pytest
from httpx import AsyncClient

@pytest.mark.asyncio
async def test_lecturer_crud_materials(async_client: AsyncClient, get_auth_headers, setup_lecturer_data):
    headers = await get_auth_headers(setup_lecturer_data["lecturer"].email, "securepassword123")
    offering_id = setup_lecturer_data["offering"].id
    
    # Create mock file in memory
    import io
    file_content = b"PDF bytes"
    
    # 1. Upload file generically
    files = {"file": ("syllabus.pdf", file_content, "application/pdf")}
    upload_resp = await async_client.post(
        "/api/v1/upload",
        files=files,
        headers=headers
    )
    assert upload_resp.status_code == 201
    file_url = upload_resp.json()["file_url"]
    
    # 2. Create Material
    data = {
        "title": "Syllabus",
        "type": "main_material",
        "visibility": "students_only",
        "file_url": file_url
    }
    
    resp = await async_client.post(
        f"/api/v1/lecturer/courses/{offering_id}/materials",
        json=data,
        headers=headers
    )
    assert resp.status_code == 201
    mat_resp = resp.json()
    mat = mat_resp.get("material", mat_resp)
    mat_id = mat["id"]
    
    # Update Material
    resp = await async_client.patch(f"/api/v1/lecturer/courses/{offering_id}/materials/{mat_id}", json={"title": "Updated Syllabus"}, headers=headers)
    assert resp.status_code == 200
    updated_mat = resp.json().get("material", resp.json())
    assert updated_mat["title"] == "Updated Syllabus"
    
    # Verify index fails for students_only
    resp = await async_client.post(f"/api/v1/lecturer/courses/{offering_id}/materials/{mat_id}/index", headers=headers)
    assert resp.status_code == 400
    assert "Cannot index a students-only material" in resp.json()["detail"]
    
    # Make visible to AI and Index
    await async_client.patch(f"/api/v1/lecturer/courses/{offering_id}/materials/{mat_id}", json={"visibility": "ai_only"}, headers=headers)
    resp = await async_client.post(f"/api/v1/lecturer/courses/{offering_id}/materials/{mat_id}/index", headers=headers)
    assert resp.status_code == 200
    assert "Indexing job queued" in resp.json()["message"]
    
    # Try indexing again immediately (should hit lock)
    resp = await async_client.post(f"/api/v1/lecturer/courses/{offering_id}/materials/{mat_id}/index", headers=headers)
    assert resp.status_code == 400
    assert "currently being processed" in resp.json()["detail"]
    
    # Wait, actually we can't fully test unindex success here because it requires gemini_document_name to be set.
    # The first index call just queues it, so gemini_document_name is null. 
    # Calling unindex now will fail with "Material is not indexed in Gemini."
    resp = await async_client.post(f"/api/v1/lecturer/courses/{offering_id}/materials/{mat_id}/unindex", headers=headers)
    assert resp.status_code == 400
    assert "Material is not indexed in Gemini" in resp.json()["detail"]
    
    # Delete Material
    resp = await async_client.delete(f"/api/v1/lecturer/courses/{offering_id}/materials/{mat_id}", headers=headers)
    assert resp.status_code == 200
