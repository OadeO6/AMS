"""AI utilities for task question generation and marking guide parsing.

Backed by Gemini via the GeminiClientWrapper. Returns structured JSON
conforming strictly to the task.py Pydantic schemas.
"""

from __future__ import annotations

import structlog
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.task import QuestionBase, MarkingGuideQuestion
from app.services.gemini_wrapper import GeminiClientWrapper
from app.services.storage import storage_service

logger = structlog.get_logger()

QUESTION_GENERATION_SYSTEM_PROMPT = """
You are an academic assessment designer. Given academic material, generate a set of
exam questions that test deep understanding. Follow the JSON schema exactly.
Rules:
- Each main question must have 2–5 sub-questions.
- Sub-question scores must be positive floats that sum to the parent score.
- `number` fields are 1-indexed integers.
- Write specific, open-ended questions — avoid trivial yes/no questions.
"""

MARKING_GUIDE_SYSTEM_PROMPT = """
You are an experienced academic marker. Parse the provided marking guide document
and extract a structured rubric. Follow the JSON schema exactly.
Rules:
- Preserve the question and sub-question numbering from the source document.
- For each sub-question, provide a concise `sample_answer` and a specific `marking_note`.
- Scores must be positive floats. Infer from context if not explicit.
- `marking_note` should explain what earns full vs partial marks.
"""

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
        Call Gemini to generate a structured question list from academic material.
        Returns list[dict] matching QuestionBase schema.
        """
        prompt = await self._build_generation_prompt(source_text, file_url)
        
        result = await self._wrapper.generate_content_json(
            db=self._db,
            prompt=prompt,
            response_schema=list[QuestionBase],
            system_instruction=QUESTION_GENERATION_SYSTEM_PROMPT,
            call_type="task_question_generation",
        )
        
        # response.parsed returns list[QuestionBase] — convert to dicts
        return [q.model_dump() for q in result]

    async def parse_marking_guide(
        self,
        source_text: str | None = None,
        file_url: str | None = None,
    ) -> list[dict]:
        """
        Call Gemini to parse a marking guide into structured rubric JSON.
        Returns list[dict] matching MarkingGuideQuestion schema.
        """
        prompt = await self._build_parsing_prompt(source_text, file_url)
        
        result = await self._wrapper.generate_content_json(
            db=self._db,
            prompt=prompt,
            response_schema=list[MarkingGuideQuestion],
            system_instruction=MARKING_GUIDE_SYSTEM_PROMPT,
            call_type="task_marking_guide_parse",
        )
        return [q.model_dump() for q in result]

    # ------ private ------

    async def _resolve_content(self, source_text: str | None, file_url: str | None) -> str:
        """Resolves the content to send to Gemini. Uses source_text if provided, otherwise downloads file_url."""
        if source_text:
            return source_text
            
        if file_url:
            # We are extracting text locally rather than using the Gemini Files API
            # because this is a simple synchronous unary call and doesn't warrant
            # managing remote Gemini file state and ingestion operations.
            try:
                content = await storage_service.get_file_text(file_url)
                if not content:
                    logger.warning("File downloaded but no text extracted", file_url=file_url)
                    return f"[Document at URL: {file_url} (No text could be extracted)]"
                return content
            except Exception as e:
                logger.error("Failed to extract text from file_url", file_url=file_url, error=str(e))
                # Fallback to just giving the URL and seeing if the prompt provides enough context elsewhere
                # (though usually it will just fail to generate meaningful content)
                return f"[Document at URL: {file_url} (Failed to download or extract)]"
                
        return "[No source content provided]"

    async def _build_generation_prompt(self, source_text: str | None, file_url: str | None) -> str:
        content = await self._resolve_content(source_text, file_url)
        return f"Generate exam questions from the following academic content:\\n---\\n{content}\\n---"

    async def _build_parsing_prompt(self, source_text: str | None, file_url: str | None) -> str:
        content = await self._resolve_content(source_text, file_url)
        return f"Parse the following marking guide into a structured rubric:\\n---\\n{content}\\n---"
