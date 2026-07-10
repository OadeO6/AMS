# src/app/schemas/shared.py
from pydantic import BaseModel

class FileUploadResponse(BaseModel):
    message: str
    file_url: str
