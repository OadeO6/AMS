"""AI utilities for task question generation and marking guide parsing.

Backed by Gemini via the GeminiClientWrapper. Returns structured JSON
conforming strictly to the task.py Pydantic schemas.
"""

from __future__ import annotations

import structlog
from typing import Any
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.task import QuestionBase, MarkingGuideQuestion, SubQuestionBase, MarkingGuideSubQuestion, MarkingGuideParseResult
from typing import Literal
from pydantic import Field, BaseModel
from app.services.gemini_wrapper import GeminiClientWrapper
from app.services.storage import storage_service

logger = structlog.get_logger()

QUESTION_GENERATION_SYSTEM_PROMPT = """
You are an academic assessment parsing assistant. Your task is to detect the questions in the provided material and perfectly extract and format them into the specified JSON schema.

CRITICAL VALIDATION RULES:
1. Check if the provided document actually contains exam or assessment questions.
2. If the document does NOT contain questions (e.g. it is a syllabus, a blank document, or a casual email):
   - Set the `status` field to "error".
   - Set the `error` field to an explicit and detailed message explaining exactly what is wrong (e.g., "The uploaded document appears to be a syllabus, not an assessment paper with questions").
   - Leave `questions` empty.
3. If validation passes, set `status` to "success" and extract the questions according to the extraction rules.

Extraction Rules (only if validation passes):
- Do NOT generate your own questions or change the wording of the questions.
- Do NOT add new questions or remove any questions present in the material.
- Each main question must have sub-questions as they appear in the source.
- EVERY main question MUST have at least one sub-question. If the source material is a flat list of questions (e.g. 1, 2, 3...) with NO sub-questions:
  - Do NOT group multiple questions together into a single main question.
  - Extract each flat question as its own separate Main Question.
  - Set the Main Question text to the exact text of the question.
  - Create exactly ONE sub-question for it (e.g., 1.1) and set its text to be exactly the same as the Main Question text.
- `number` fields are 1-indexed integers.
- Extract scores if present; if not explicit, infer them as positive floats summing to the parent score.
"""

MARKING_GUIDE_SYSTEM_PROMPT = """
You are an experienced academic marker and extraction assistant. Parse the provided document and extract the structured marking rubric exactly as it appears.

You will be provided with the original set of questions for the task.
CRITICAL VALIDATION RULES:
1. Check if the provided document is actually a marking guide (it must contain answers, rubrics, or scoring criteria).
2. Compare the original questions with the questions found in the document.
3. If the document is NOT a marking guide, OR if the questions in the document differ significantly from the original questions in structure or content:
   - Set the `status` field to "error".
   - Set the `error` field to an explicit and detailed message explaining exactly what is wrong (e.g., "The uploaded document is a syllabus, not a marking guide", or "The marking guide contains 5 main questions, but the original task only has 3").
   - Leave `questions` empty.
4. If validation passes, set `status` to "success" and extract the questions.

Extraction Rules (only if validation passes):
- Preserve the exact question and sub-question numbering and wording from the source document.
- EVERY main question MUST have at least one sub-question. If the source material is a flat list of questions (e.g. 1, 2, 3...) with NO sub-questions:
  - Do NOT group multiple questions together.
  - Extract each flat question as its own separate Main Question.
  - Set the Main Question text to the exact text of the question.
  - Create exactly ONE sub-question for it (e.g., 1.1) and map the sample answer and marking note to it.
- Do NOT generate new questions or answers. Extract the provided `sample_answer` and `marking_note`.
- Scores must be positive floats. Infer from context only if not explicit.
"""

class AIQuestionResponse(QuestionBase):
    sub_questions: list[SubQuestionBase] = Field(min_length=1)

class AIQuestionParseResult(BaseModel):
    status: Literal["success", "error"] = Field(
        description="Must be 'success' if parsing is valid, or 'error' if validation fails."
    )
    error: str | None = Field(
        default=None, 
        description="If status is 'error', provide a detailed error message explaining exactly why it failed."
    )
    questions: list[AIQuestionResponse] = Field(default_factory=list)

class AIMarkingGuideQuestion(MarkingGuideQuestion):
    sub_questions: list[MarkingGuideSubQuestion] = Field(min_length=1)

class TaskAIService:
    def __init__(self, db: AsyncSession, wrapper: GeminiClientWrapper):
        self._db = db
        self._wrapper = wrapper

    async def generate_questions(
        self,
        source_text: str | None = None,
        file_url: str | None = None,
        delete_source_file: bool = False,
    ) -> list[dict]:
        """
        Call Gemini to extract a structured question list from academic material.
        Returns list[dict] matching QuestionBase schema.
        If delete_source_file=True, the source file_url is deleted from storage after extraction.
        """
        contents, gemini_file = await self._prepare_contents(
            source_text, file_url, "Extract exam questions from the provided material."
        )
        
        try:
            result = await self._wrapper.generate_content_json(
                db=self._db,
                prompt=contents,
                response_schema=AIQuestionParseResult,
                system_instruction=QUESTION_GENERATION_SYSTEM_PROMPT,
                call_type="task_question_generation",
            )
            if result.status == "error":
                error_msg = result.error or "Question extraction failed: The document may not contain valid questions."
                raise ValueError(error_msg)
            return [q.model_dump() for q in result.questions]
        finally:
            await self._cleanup_file(gemini_file)
            if delete_source_file and file_url:
                await self._delete_source_file(file_url)

    async def parse_marking_guide(
        self,
        source_text: str | None = None,
        file_url: str | None = None,
        original_questions_json: str | None = None,
        delete_source_file: bool = False,
    ) -> list[dict]:
        """
        Call Gemini to parse a marking guide into structured rubric JSON.
        Validates against original questions if provided.
        Returns list[dict] matching MarkingGuideQuestion schema.
        Raises ValueError if the AI detects discrepancies.
        If delete_source_file=True, the source file_url is deleted from storage after extraction.
        """
        base_prompt = "Parse this marking guide into a structured rubric."
        if original_questions_json:
            base_prompt += f"\n\nOriginal Task Questions:\n{original_questions_json}"

        contents, gemini_file = await self._prepare_contents(
            source_text, file_url, base_prompt
        )
        
        try:
            result = await self._wrapper.generate_content_json(
                db=self._db,
                prompt=contents,
                response_schema=MarkingGuideParseResult,
                system_instruction=MARKING_GUIDE_SYSTEM_PROMPT,
                call_type="task_marking_guide_parse",
            )
            if result.status == "error":
                error_msg = result.error or "Marking guide validation failed."
                raise ValueError(error_msg)
            return [q.model_dump() for q in result.questions]
        finally:
            await self._cleanup_file(gemini_file)
            if delete_source_file and file_url:
                await self._delete_source_file(file_url)

    # ------ private ------

    async def _prepare_contents(
        self, source_text: str | None, file_url: str | None, base_prompt: str
    ) -> tuple[list, Any | None]:
        """
        Prepares the `contents` list for Gemini, handling file uploads if needed.
        Returns (contents_list, uploaded_gemini_file_object).
        """
        contents = []
        gemini_file = None

        if file_url:
            import tempfile
            import os
            
            # 1. Download to temp file with original extension
            _, ext = os.path.splitext(file_url)
            if not ext:
                ext = ".tmp"
            fd, temp_path = tempfile.mkstemp(suffix=ext)
            os.close(fd)
            try:
                await storage_service.download_file_to_path(file_url, temp_path)
                
                # Use markitdown for document formats that Gemini doesn't natively support well
                if ext in [".docx", ".doc", ".pptx", ".ppt", ".xlsx", ".xls"]:
                    from markitdown import MarkItDown
                    md = MarkItDown()
                    result = md.convert(temp_path)
                    contents.append(f"Document content from {file_url}:\n\n{result.text_content}")
                else:
                    # 2. Upload to Gemini natively
                    logger.info("Uploading file to Gemini", file_url=file_url, suffix=ext)
                    gemini_file = await self._wrapper.client.aio.files.upload(file=temp_path)
                    contents.append(gemini_file)
            except Exception as e:
                logger.error("Failed to process file_url for Gemini upload or parse", file_url=file_url, error=str(e))
                contents.append(f"[Document at URL: {file_url} (Failed to process)]")
            finally:
                if os.path.exists(temp_path):
                    os.remove(temp_path)

        if source_text:
            contents.append(source_text)

        contents.append(base_prompt)
        return contents, gemini_file

    async def _cleanup_file(self, gemini_file: Any | None) -> None:
        """Helper to delete a temporary Gemini file."""
        if gemini_file:
            try:
                await self._wrapper.client.aio.files.delete(name=gemini_file.name)
                logger.info("Deleted temporary Gemini file", name=gemini_file.name)
            except Exception as e:
                logger.warning("Failed to delete temporary Gemini file", name=gemini_file.name, error=str(e))

    async def _delete_source_file(self, file_url: str) -> None:
        """Delete the source extraction file from object storage (best-effort)."""
        try:
            await storage_service.delete_file(file_url)
            logger.info("Deleted source extraction file from storage", file_url=file_url)
        except Exception as e:
            logger.warning("Failed to delete source extraction file", file_url=file_url, error=str(e))
