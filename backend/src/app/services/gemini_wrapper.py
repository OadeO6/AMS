import logging
import uuid
from contextlib import asynccontextmanager
from collections.abc import AsyncGenerator
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from google import genai
from google.genai import types, interactions
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.models.tutor import GeminiUsageLog
from app.models.course import Course

logger = logging.getLogger(__name__)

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
            tools.append({
                "type": "file_search",
                "file_search_store_names": [file_search_store_name]
            })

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
            # Convert list[types.Content] to the list[StepParam] format that the
            # Interactions API expects. We must use interactions.UserInputStep and 
            # interactions.ModelOutputStep with a list of interactions.TextContent objects.
            def _content_to_step(content: types.Content) -> Any:
                text_parts = [
                    interactions.TextContent(text=p.text) 
                    for p in (content.parts or []) if getattr(p, "text", None)
                ]
                if content.role == "user":
                    return interactions.UserInputStep(content=text_parts)
                else:
                    return interactions.ModelOutputStep(content=text_parts)
            
            steps: list[Any] = [_content_to_step(c) for c in context.history]
            steps.append(
                interactions.UserInputStep(
                    content=[interactions.TextContent(text=context.student_message)]
                )
            )
            kwargs["input"] = steps
            
        else:
            raise ValueError(f"Unknown TurnContext type: {type(context)}")

        # 3. Rate Limiting (Acquire)
        # Background calls (ingestion, summary) use lower priority = 1 to yield to interactive turns
        priority = 0 if call_type == "chat_turn" else 1
        req_idx = kwargs.pop('_req_idx', None)

        status_code = 200
        headers: dict[str, str] = {}
        interaction_id = None
        prompt_tokens = None
        candidate_tokens = None
        fork_suggestion = None

        # 4. Execute API Call
        try:
            async with self.rate_limiter.acquire(priority=priority, req_idx=req_idx):
                response_stream = await self.client.aio.interactions.create(**kwargs)
                
                async for event in response_stream:
                    event_type = getattr(event, 'event_type', None)
                    
                    # step.delta — streamed text/tool chunks
                    if event_type == 'step.delta':
                        delta = getattr(event, 'delta', None)
                        if delta is not None:
                            delta_type = getattr(delta, 'type', None)
                            if delta_type == 'text':
                                text = getattr(delta, 'text', None)
                                if text:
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
                created_at=datetime.now(timezone.utc),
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
                created_at=datetime.now(timezone.utc),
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
        session_id: uuid.UUID | None = None
    ) -> str:
        """Uploads a file to Gemini and adds it to the specified store. Returns the Gemini document name."""
        import asyncio
        upload_config = {"display_name": display_name}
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
