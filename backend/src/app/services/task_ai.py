"""AI utilities for task question generation and marking guide parsing.

Backed by Gemini via the GeminiClientWrapper. Returns structured JSON
conforming strictly to the task.py Pydantic schemas.
"""

from __future__ import annotations

import structlog
from typing import Any
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.task import QuestionBase, MarkingGuideQuestion, SubQuestionBase, MarkingGuideSubQuestion
from pydantic import Field
from app.services.gemini_wrapper import GeminiClientWrapper
from app.services.storage import storage_service

logger = structlog.get_logger()

QUESTION_GENERATION_SYSTEM_PROMPT = """
You are an academic assessment parsing assistant. Your task is to detect the questions in the provided material and perfectly extract and format them into the specified JSON schema.
Rules:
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
You are an experienced academic marker and extraction assistant. Parse the provided marking guide document and extract the structured rubric exactly as it appears. Follow the JSON schema exactly.
Rules:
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
    ) -> list[dict]:
        """
        Call Gemini to extract a structured question list from academic material.
        Returns list[dict] matching QuestionBase schema.
        """
        contents, gemini_file = await self._prepare_contents(
            source_text, file_url, "Extract exam questions from the provided material."
        )
        
        try:
            result = await self._wrapper.generate_content_json(
                db=self._db,
                prompt=contents,
                response_schema=list[AIQuestionResponse],
                system_instruction=QUESTION_GENERATION_SYSTEM_PROMPT,
                call_type="task_question_generation",
            )
            return [q.model_dump() for q in result]
        finally:
            await self._cleanup_file(gemini_file)

    async def parse_marking_guide(
        self,
        source_text: str | None = None,
        file_url: str | None = None,
    ) -> list[dict]:
        """
        Call Gemini to parse a marking guide into structured rubric JSON.
        Returns list[dict] matching MarkingGuideQuestion schema.
        """
        contents, gemini_file = await self._prepare_contents(
            source_text, file_url, "Parse this marking guide into a structured rubric."
        )
        
        try:
            result = await self._wrapper.generate_content_json(
                db=self._db,
                prompt=contents,
                response_schema=list[AIMarkingGuideQuestion],
                system_instruction=MARKING_GUIDE_SYSTEM_PROMPT,
                call_type="task_marking_guide_parse",
            )
            return [q.model_dump() for q in result]
        finally:
            await self._cleanup_file(gemini_file)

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
            
            # 1. Download to temp file
            fd, temp_path = tempfile.mkstemp(suffix=".tmp")
            os.close(fd)
            try:
                await storage_service.download_file_to_path(file_url, temp_path)
                # 2. Upload to Gemini
                logger.info("Uploading file to Gemini", file_url=file_url)
                gemini_file = await self._wrapper.client.aio.files.upload(file=temp_path)
                contents.append(gemini_file)
            except Exception as e:
                logger.error("Failed to process file_url for Gemini upload", file_url=file_url, error=str(e))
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
