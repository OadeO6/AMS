import structlog
import uuid
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from google import genai
from google.genai import types
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.course import Course
from app.models.tutor import GeminiUsageLog

logger = structlog.get_logger()

# ------------------------------------------------------------------
# Turn Context Types
# ------------------------------------------------------------------

@dataclass
class PreviousInteractionContext:
    """Context strategy: continue from a recent Interaction ID."""
    last_interaction_id: str
    student_message: str

@dataclass
class SummaryReplayContext:
    """Context strategy: fallback using the rolling summary."""
    rolling_summary: str
    student_message: str

@dataclass
class FullHistoryContext:
    """Context strategy: pass the entire un-summarized session history."""
    history: list[types.Content]
    student_message: str

TurnContext = PreviousInteractionContext | SummaryReplayContext | FullHistoryContext


# ------------------------------------------------------------------
# Result Types
# ------------------------------------------------------------------

@dataclass
class GeminiStreamChunk:
    text: str

@dataclass
class GeminiStreamResult:
    interaction_id: str | None
    prompt_token_count: int | None
    candidate_token_count: int | None
    status_code: int
    headers: dict[str, str]
    fork_suggestion: dict | None = None


# ------------------------------------------------------------------
# Tool Stubs
# ------------------------------------------------------------------

async def get_course_outline(course_id: str, db: AsyncSession) -> str | None:
    """
    Retrieve the official course outline/syllabus.
    
    Returns the course outline as a string if available, or None if not found.
    """
    try:
        course_uuid = uuid.UUID(course_id)
    except ValueError:
        return None

    result = await db.execute(select(Course).where(Course.id == course_uuid))
    course = result.scalar_one_or_none()

    if not course or not course.description:
        return None

    return course.description


# ------------------------------------------------------------------
# Rate Limiter Interface Stub
# ------------------------------------------------------------------

class GeminiRateLimiterInterface:
    """
    Abstract interface for the B2 Rate Limiter.
    """
    @asynccontextmanager
    async def acquire(self, priority: int = 0, req_idx: int | None = None) -> AsyncGenerator[None, None]:
        """Block until a slot is available."""
        yield

    def report_result(self, status_code: int, response_headers: dict[str, str]) -> None:
        """Feed real response data back to adapt pacing."""
        pass


# ------------------------------------------------------------------
# Client Wrapper
# ------------------------------------------------------------------

class GeminiClientWrapper:
    """
    Sole component permitted to call the google-genai SDK.
    Handles TurnContext mapping, tool attachment, streaming, and rate limiter hooks.
    """
    def __init__(
        self,
        api_key: str,
        model_id: str,
        rate_limiter: GeminiRateLimiterInterface,
    ):
        self.client = genai.Client(api_key=api_key)
        self.model_id = model_id
        self.rate_limiter = rate_limiter

    async def generate_chat_turn(
        self,
        context: TurnContext,
        system_instruction: str,
        db: AsyncSession,
        call_type: str = "chat_turn",
        session_id: uuid.UUID | None = None,
        file_search_store_name: str | None = None,
        _req_idx: str | None = None,
    ) -> AsyncGenerator[GeminiStreamChunk | GeminiStreamResult, None]:

        # 1. Build Tools
        # interactions.create requires ToolParam dicts with a discriminated 'type' key —
        # NOT types.Tool Pydantic objects or raw Python callables (those only work with
        # generate_content's pre-processing layer, not the Interactions API).
        tools: list[dict[str, Any]] = [
            {
                "type": "function",
                "name": "get_course_outline",
                "description": (
                    "Retrieve the official course outline/syllabus for a given course. "
                    "Returns the outline as a string if available, or null if not found."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "course_id": {
                            "type": "string",
                            "description": "The unique identifier of the course."
                        }
                    },
                    "required": ["course_id"]
                }
            },
            {
                "type": "function",
                "name": "suggest_fork",
                "description": (
                    "Suggest exploring a tangential topic in a separate thread. "
                    "Call this only if the student's question clearly diverges "
                    "from the main conversation and would benefit from isolation."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "topic": {
                            "type": "string",
                            "description": "Concise name of the tangential topic."
                        },
                        "reason": {
                            "type": "string",
                            "description": "Why this would benefit from a separate thread."
                        }
                    },
                    "required": ["topic", "reason"]
                }
            }
        ]

        if file_search_store_name:
            # Google GenAI Interactions API currently does not allow combining built-in tools (file_search) 
            # with function calling in the same request.
            # We prioritize file_search if a store is configured.
            logger.warning("file_search_store_name provided: disabling function calling (suggest_fork, get_course_outline) due to API limitations.")
            tools = [{
                "type": "file_search",
                "file_search_store_names": [file_search_store_name]
            }]

        # 2. Map Context Arguments
        kwargs: dict[str, Any] = {
            "model": self.model_id,
            "system_instruction": system_instruction,
            "tools": tools,
            "stream": True,
        }

        if isinstance(context, PreviousInteractionContext):
            kwargs["previous_interaction_id"] = context.last_interaction_id
            kwargs["input"] = context.student_message

        elif isinstance(context, SummaryReplayContext):
            combined_input = f"Session History Summary:\n{context.rolling_summary}\n\nStudent: {context.student_message}"
            kwargs["input"] = combined_input

        elif isinstance(context, FullHistoryContext):
            history_text = "\n".join([
                f"{'Student' if c.role == 'user' else 'Tutor'}: {c.parts[0].text}"
                for c in context.history
            ])
            if history_text:
                kwargs["input"] = f"Session History:\n{history_text}\n\nStudent: {context.student_message}"
            else:
                kwargs["input"] = context.student_message

        else:
            raise ValueError(f"Unknown TurnContext type: {type(context)}")

        # 3. Rate Limiting (Acquire)
        # Background calls (ingestion, summary) use lower priority = 1 to yield to interactive turns
        priority = 0 if call_type == "chat_turn" else 1
        req_idx = _req_idx

        status_code = 200
        headers: dict[str, str] = {}
        interaction_id = None
        prompt_tokens = None
        candidate_tokens = None
        fork_suggestion = None

        # 4. Execute API Call
        accumulated_text = ""
        try:
            async with self.rate_limiter.acquire(priority=priority, req_idx=req_idx):
                response_stream = await self.client.aio.interactions.create(**kwargs)

                async for event in response_stream:
                    event_type = getattr(event, 'event_type', None)

                    if event_type == 'error':
                        error_obj = getattr(event, 'error', None)
                        msg = getattr(error_obj, 'message', str(error_obj))
                        raise RuntimeError(f"Gemini API returned error event: {msg}")

                    # step.delta — streamed text/tool chunks
                    elif event_type == 'step.delta':
                        delta = getattr(event, 'delta', None)
                        if delta is not None:
                            delta_type = getattr(delta, 'type', None)
                            if delta_type == 'text':
                                text = getattr(delta, 'text', None)
                                if text:
                                    accumulated_text += text
                                    yield GeminiStreamChunk(text=text)
                            elif delta_type == 'function_call':
                                function_call = getattr(delta, 'function_call', None)
                                if function_call and getattr(function_call, 'name', None) == 'suggest_fork':
                                    args = getattr(function_call, 'args', None)
                                    if args:
                                        if isinstance(args, dict):
                                            fork_suggestion = args
                                        else:
                                            try:
                                                fork_suggestion = dict(args)
                                            except Exception:
                                                pass

                    # interaction.completed — final metadata (interaction_id + token counts)
                    elif event_type == 'interaction.completed':
                        completed_interaction = getattr(event, 'interaction', None)
                        if completed_interaction is not None:
                            interaction_id = getattr(completed_interaction, 'id', None)
                            usage = getattr(completed_interaction, 'usage', None)
                            if usage is not None:
                                prompt_tokens = getattr(usage, 'total_input_tokens', None)
                                candidate_tokens = getattr(usage, 'total_output_tokens', None)
                        
                        # Extract JSON fork suggestion from accumulated text
                        import re
                        import json
                        match = re.search(r"```json fork_suggestion\s*(\{.*?\})\s*```", accumulated_text, re.DOTALL)
                        if match and not fork_suggestion:
                            try:
                                fork_suggestion = json.loads(match.group(1))
                            except Exception as e:
                                logger.warning(f"Failed to parse inline fork suggestion: {e}")

        except Exception as e:
            # Attempt to extract raw headers and status code from API errors
            status_code = getattr(e, 'code', 500)
            if hasattr(e, 'response') and hasattr(e.response, 'headers'):
                headers = dict(e.response.headers)
            raise e

        finally:
            # 5. Rate Limiting (Report Result)
            self.rate_limiter.report_result(status_code, headers)

            # 6. Usage Logging (B3) — one row per call, always
            was_rate_limited = status_code == 429
            log_row = GeminiUsageLog(
                id=uuid.uuid4(),
                session_id=session_id,
                call_type=call_type,
                status_code=status_code,
                was_rate_limited=was_rate_limited,
                prompt_token_count=prompt_tokens,
                candidate_token_count=candidate_tokens,
                created_at=datetime.now(UTC),
            )
            db.add(log_row)
            # Flush without full commit — caller owns the transaction boundary
            await db.flush()

            # Yield final metadata result
            yield GeminiStreamResult(
                interaction_id=interaction_id,
                prompt_token_count=prompt_tokens,
                candidate_token_count=candidate_tokens,
                status_code=status_code,
                headers=headers,
                fork_suggestion=fork_suggestion
            )

    # ------------------------------------------------------------------
    # Structured JSON Generator Wrapper
    # ------------------------------------------------------------------

    async def generate_content_json(
        self,
        db: AsyncSession,
        prompt: str | list,
        response_schema: type | list,
        system_instruction: str = "",
        call_type: str = "task_ai",
        session_id: uuid.UUID | None = None,
    ) -> Any:
        """
        Single-turn unary call that returns structured, Pydantic-validated output.

        Uses Gemini's native JSON mode (response_mime_type + response_schema) to
        instruct the model to emit JSON conforming to the schema. The raw JSON text
        is then validated server-side with pydantic.TypeAdapter, giving us a
        fully-validated Python object.

        Note: response.parsed does not exist in google-genai SDK v2.10.
        The correct approach is response.text → TypeAdapter.validate_json().

        Applies rate limiting (priority=1 — background) and writes a GeminiUsageLog row.
        """
        from pydantic import TypeAdapter

        status_code = 200
        headers: dict[str, str] = {}
        prompt_tokens = None
        candidate_tokens = None

        try:
            async with self.rate_limiter.acquire(priority=1):
                config = types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=response_schema,
                    system_instruction=system_instruction,
                )
                response = await self.client.aio.models.generate_content(
                    model=self.model_id,
                    contents=prompt,
                    config=config,
                )

                if response.usage_metadata:
                    prompt_tokens = getattr(response.usage_metadata, "prompt_token_count", None)
                    candidate_tokens = getattr(response.usage_metadata, "candidates_token_count", None)

                raw_text = response.text
                if not raw_text:
                    logger.error(
                        "generate_content_json received empty response",
                        call_type=call_type,
                    )
                    raise ValueError("Gemini returned an empty response for JSON generation.")

                # Validate against the Pydantic schema — raises ValidationError on mismatch
                adapter = TypeAdapter(response_schema)
                return adapter.validate_json(raw_text)

        except Exception as e:
            status_code = getattr(e, "code", 500)
            if hasattr(e, "response") and hasattr(e.response, "headers"):
                headers = dict(e.response.headers)
            logger.error("generate_content_json failed", call_type=call_type, error=str(e))
            
            from app.exceptions import AppException
            from google.genai.errors import ClientError
            if isinstance(e, ClientError):
                raise AppException(status_code=e.code or 500, detail=f"Gemini API Error: {e.message}") from e
            raise AppException(status_code=500, detail=f"AI generation failed: {str(e)}") from e

        finally:
            self.rate_limiter.report_result(status_code, headers)
            log_row = GeminiUsageLog(
                id=uuid.uuid4(),
                session_id=session_id,
                call_type=call_type,
                status_code=status_code,
                was_rate_limited=(status_code == 429),
                prompt_token_count=prompt_tokens,
                candidate_token_count=candidate_tokens,
                created_at=datetime.now(UTC),
            )
            db.add(log_row)
            await db.flush()


    # ------------------------------------------------------------------
    # Ingestion API Wrappers
    # ------------------------------------------------------------------

    async def _execute_with_tracking(
        self,
        db: AsyncSession,
        call_type: str,
        priority: int,
        session_id: uuid.UUID | None,
        func,
        *args,
        **kwargs
    ) -> Any:
        """Helper to wrap unary Gemini API calls with rate limiting and logging."""
        status_code = 200
        headers: dict[str, str] = {}

        try:
            async with self.rate_limiter.acquire(priority=priority):
                return await func(*args, **kwargs)
        except Exception as e:
            status_code = getattr(e, 'code', 500)
            if hasattr(e, 'response') and hasattr(e.response, 'headers'):
                headers = dict(e.response.headers)
            raise e
        finally:
            self.rate_limiter.report_result(status_code, headers)
            was_rate_limited = status_code == 429
            log_row = GeminiUsageLog(
                id=uuid.uuid4(),
                session_id=session_id,
                call_type=call_type,
                status_code=status_code,
                was_rate_limited=was_rate_limited,
                created_at=datetime.now(UTC),
            )
            db.add(log_row)
            await db.flush()

    async def create_file_search_store(
        self,
        db: AsyncSession,
        display_name: str,
        call_type: str = "ingestion",
        session_id: uuid.UUID | None = None
    ) -> str:
        """Create a new file search store and return its unique name."""
        config = types.CreateFileSearchStoreConfig(display_name=display_name)
        store = await self._execute_with_tracking(
            db, call_type, 1, session_id,
            self.client.aio.file_search_stores.create, config=config
        )
        return store.name

    async def upload_file_to_store(
        self,
        db: AsyncSession,
        file_path: str,
        display_name: str,
        store_name: str,
        call_type: str = "ingestion",
        session_id: uuid.UUID | None = None,
        custom_metadata: list[dict] | None = None
    ) -> str:
        """Uploads a file to Gemini and adds it to the specified store. Returns the Gemini document name."""
        import asyncio
        upload_config = {"display_name": display_name}
        if custom_metadata:
            upload_config["custom_metadata"] = custom_metadata
        operation = await self._execute_with_tracking(
            db, call_type, 1, session_id,
            self.client.aio.file_search_stores.upload_to_file_search_store,
            file_search_store_name=store_name,
            file=file_path,
            config=upload_config
        )

        # Poll the operation until it's done
        while not operation.done:
            await asyncio.sleep(2)
            operation = await self.client.aio.operations.get(operation=operation)

        if operation.error:
            raise Exception(f"Upload failed: {operation.error}")

        return operation.response.document_name if operation.response else ""

    async def delete_file(
        self,
        db: AsyncSession,
        file_name: str,
        call_type: str = "ingestion",
        session_id: uuid.UUID | None = None
    ) -> None:
        """Deletes a document from Gemini File Search Store."""
        # Note: we are passing document_name here because we switched to the single-step flow.
        await self._execute_with_tracking(
            db, call_type, 1, session_id,
            self.client.aio.file_search_stores.documents.delete, name=file_name, config={"force": True}
        )
