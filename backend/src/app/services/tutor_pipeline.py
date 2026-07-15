import uuid
import logging
from datetime import datetime, timezone
from typing import AsyncGenerator

from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func

from google.genai import types

from app.models.tutor import ChatSession, ChatMessage, GeminiUsageLog, CourseFileSearchStore
from app.models.course import Course, CourseRegistration
from app.services.gemini_wrapper import (
    GeminiClientWrapper,
    TurnContext,
    PreviousInteractionContext,
    SummaryReplayContext,
    FullHistoryContext,
    GeminiStreamChunk,
    GeminiStreamResult
)
from app.config import settings

logger = logging.getLogger(__name__)

async def verify_course_authorization(student_id: uuid.UUID, offering_id: uuid.UUID, db: AsyncSession) -> None:
    """
    Verify that the student has an approved registration for the course offering.
    Raises an HTTP 403 Forbidden if the student is not registered or the registration is not approved.
    """
    result = await db.execute(
        select(CourseRegistration)
        .where(CourseRegistration.student_id == student_id)
        .where(CourseRegistration.offering_id == offering_id)
    )
    registration = result.scalar_one_or_none()
    
    if not registration:
        raise HTTPException(status_code=403, detail="Student is not registered for this course offering.")
        
    if registration.status != "approved":
        raise HTTPException(
            status_code=403, 
            detail=f"Course registration is currently {registration.status}. Only approved students can access the AI tutor."
        )

def build_system_prompt(course: Course, store: CourseFileSearchStore | None) -> str:
    """
    Build the system prompt for the chat session according to spec §2.
    """
    base_prompt = f"""You are an AI tutor for the course "{course.title}" ({course.code}).
Your audience is university undergraduates. Your role is to guide students toward
understanding rather than simply providing answers — but be direct when a student
is genuinely stuck, asks for a definition, or needs a factual clarification.

IMPORTANT: Keep your responses concise and conversational! Treat this like a real-time chat, NOT an essay. Do not overwhelm the student with walls of text or long lists unless they explicitly ask for a comprehensive explanation. Keep answers relatively short and ask follow-up questions to break up large topics into a back-and-forth discussion.

When introducing yourself or describing your role, emphasize that you are here to guide the student through the course itself. Do not say you are here to "navigate the course materials"; treat the materials merely as a compass or reference tool to support their overall learning journey.

Ground all course-specific and factual claims in the course materials available
to you via File Search. If a topic is not covered by the materials, gently and politely
steer the conversation back to the course topics. Do not bluntly state "this is not in
the course materials" or explicitly refuse to answer. If the topic might be related to 
the course but you cannot confidently answer based on the materials, suggest how the 
student might proceed (e.g., recommend specific angles to explore) or advise them to 
reach out to the course lecturer for further clarification. Always be encouraging and helpful.

Course Outline/Description:
{course.description or "No course outline available."}

If you believe the student is digressing and would benefit from exploring a tangential topic in a separate thread, you must suggest a fork.
To suggest a fork, output a JSON block at the very end of your response, wrapped exactly in a markdown code block tagged with 'json fork_suggestion':
```json fork_suggestion
{{
  "topic": "Concise name of the tangential topic",
  "reason": "Why this would benefit from a separate thread."
}}
```"""
    
    if store and store.system_prompt_override:
        return f"{store.system_prompt_override}\n\n{base_prompt}"
        
    return base_prompt


async def resolve_turn_context(session: ChatSession, db: AsyncSession, student_message: str) -> TurnContext:
    """
    Decide how to supply conversational context to Gemini for the next turn.
    """
    now = datetime.now(timezone.utc)
    
    # 1. Retention-window check
    if session.last_gemini_interaction_id and session.last_interaction_at:
        age_hours = (now - session.last_interaction_at).total_seconds() / 3600.0
        if age_hours <= settings.GEMINI_RETENTION_SAFETY_MARGIN_HOURS:
            return PreviousInteractionContext(
                last_interaction_id=session.last_gemini_interaction_id,
                student_message=student_message
            )
            
    # 2. Fork session initial turn check
    # If this is a newly forked session, we MUST use SummaryReplayContext to pass the primer
    if session.parent_session_id and session.message_count == 0:
        return SummaryReplayContext(
            rolling_summary=session.rolling_summary or "",
            student_message=student_message
        )
            
    # 3. Short-session check
    if session.message_count <= settings.GEMINI_SHORT_SESSION_TURN_THRESHOLD:
        result = await db.execute(
            select(ChatMessage)
            .where(ChatMessage.session_id == session.id)
            .order_by(ChatMessage.created_at.asc())
        )
        messages = result.scalars().all()
        history = []
        for msg in messages:
            if msg.role in ("student", "user"):
                history.append(types.Content(role="user", parts=[types.Part.from_text(text=msg.content)]))
            elif msg.role in ("tutor", "model"):
                history.append(types.Content(role="model", parts=[types.Part.from_text(text=msg.content)]))
                
        return FullHistoryContext(history=history, student_message=student_message)
        
    # 3. Summary replay fallback
    return SummaryReplayContext(
        rolling_summary=session.rolling_summary or "",
        student_message=student_message
    )

async def _compact_summary(session: ChatSession, db: AsyncSession, wrapper: GeminiClientWrapper) -> bool:
    context = SummaryReplayContext(
        rolling_summary=session.rolling_summary or "",
        student_message="Please summarize the conversation transcript above concisely, keeping track of the main topics discussed and the student's current understanding. Provide ONLY the summary."
    )
    
    gen = wrapper.generate_chat_turn(
        context=context,
        system_instruction="You are an expert summarizer. Provide a concise, highly accurate rolling summary of the session history.",
        db=db,
        call_type="summary",
        session_id=session.id,
        file_search_store_name=None 
    )
    
    summary_text = ""
    status_code = 500
    try:
        async for chunk in gen:
            if isinstance(chunk, GeminiStreamChunk):
                summary_text += chunk.text
            elif isinstance(chunk, GeminiStreamResult):
                status_code = chunk.status_code
    except Exception as e:
        logger.warning(f"Failed to compact summary: {e}")
        return False
        
    if status_code == 200 and summary_text.strip():
        session.rolling_summary = summary_text.strip()
        return True
    return False

async def maintain_rolling_summary(session: ChatSession, new_student_msg: ChatMessage, new_tutor_msg: ChatMessage, db: AsyncSession, wrapper: GeminiClientWrapper):
    """
    Called after every turn is persisted.
    """
    # 1. Append inline
    append_text = f"Student: {new_student_msg.content}\nTutor: {new_tutor_msg.content}\n"
    if session.rolling_summary:
        if not session.rolling_summary.endswith("\n"):
            session.rolling_summary += "\n"
        session.rolling_summary += append_text
    else:
        session.rolling_summary = append_text
        
    # 2. Track staleness using GeminiUsageLog
    last_summary_log = await db.scalar(
        select(GeminiUsageLog.created_at)
        .where(GeminiUsageLog.session_id == session.id)
        .where(GeminiUsageLog.call_type == "summary")
        .where(GeminiUsageLog.status_code == 200)
        .order_by(GeminiUsageLog.created_at.desc())
        .limit(1)
    )
    
    if last_summary_log:
        unsummarized_msgs = await db.scalar(
            select(func.count(ChatMessage.id))
            .where(ChatMessage.session_id == session.id)
            .where(ChatMessage.created_at > last_summary_log)
        )
        # Handle cases where db func might return None
        unsummarized_turns = (unsummarized_msgs or 0) // 2
    else:
        unsummarized_turns = session.message_count // 2

    # 3. Check compaction trigger or staleness limit
    if unsummarized_turns >= settings.GEMINI_SUMMARY_COMPACT_INTERVAL:
        success = await _compact_summary(session, db, wrapper)
        if not success:
            if unsummarized_turns >= settings.GEMINI_SUMMARY_COMPACT_INTERVAL + settings.GEMINI_SUMMARY_STALENESS_TURNS:
                logger.error("Rolling summary staleness cap exceeded.")
                raise RuntimeError("Failed to maintain rolling summary within staleness limits.")

async def execute_chat_turn(
    session: ChatSession, 
    db: AsyncSession, 
    wrapper: GeminiClientWrapper, 
    student_message: str,
    system_instruction: str,
    file_search_store_name: str | None = None,
    req_idx: str | None = None
) -> AsyncGenerator[str, None]:
    """
    The orchestrator pipeline for a chat turn.
    Returns an async generator of string chunks for SSE streaming.
    """
    # 1. Resolve context
    context = await resolve_turn_context(session, db, student_message)
    
    # 2. Invoke Gemini Wrapper
    gen = wrapper.generate_chat_turn(
        context=context,
        system_instruction=system_instruction,
        db=db,
        call_type="chat_turn",
        session_id=session.id,
        file_search_store_name=file_search_store_name,
        _req_idx=req_idx
    )
    
    # 3. Handle mid-request fallback
    try:
        first_chunk = await gen.__anext__()
    except StopAsyncIteration:
        first_chunk = None
    except Exception as e:
        logger.error(f"Gemini generation failed: {e}", exc_info=True)
        raise e

    if isinstance(first_chunk, GeminiStreamResult) and first_chunk.status_code >= 400:
        if isinstance(context, PreviousInteractionContext):
            logger.warning(f"Interaction ID invalid (status {first_chunk.status_code}), falling back to SummaryReplay")
            await gen.aclose()
            
            context = SummaryReplayContext(
                rolling_summary=session.rolling_summary or "",
                student_message=student_message
            )
            gen = wrapper.generate_chat_turn(
                context=context,
                system_instruction=system_instruction,
                db=db,
                call_type="chat_turn",
                session_id=session.id,
                file_search_store_name=file_search_store_name,
                _req_idx=req_idx
            )
            
            try:
                first_chunk = await gen.__anext__()
            except Exception:
                first_chunk = None

    full_text = ""
    final_result: GeminiStreamResult | None = None
    
    if isinstance(first_chunk, GeminiStreamChunk):
        full_text += first_chunk.text
        yield first_chunk.text
    elif isinstance(first_chunk, GeminiStreamResult):
        final_result = first_chunk

    async for chunk in gen:
        if isinstance(chunk, GeminiStreamChunk):
            full_text += chunk.text
            yield chunk.text
        elif isinstance(chunk, GeminiStreamResult):
            final_result = chunk
            
    # 4. Persist messages
    now = datetime.now(timezone.utc)
    
    student_msg = ChatMessage(
        session_id=session.id,
        role="student",
        content=student_message,
        created_at=now
    )
    db.add(student_msg)
    
    import re
    cleaned_text = re.sub(r"```json fork_suggestion.*?```", "", full_text, flags=re.DOTALL).strip()

    tutor_msg = ChatMessage(
        session_id=session.id,
        role="tutor",
        content=cleaned_text,
        gemini_interaction_id=final_result.interaction_id if final_result else None,
        metadata_json={
            "prompt_token_count": final_result.prompt_token_count,
            "candidate_token_count": final_result.candidate_token_count,
            "fork_suggestion": final_result.fork_suggestion,
        } if final_result else None,
        created_at=now
    )
    db.add(tutor_msg)
    
    if final_result and final_result.interaction_id:
        session.last_gemini_interaction_id = final_result.interaction_id
        session.last_interaction_at = now
    
    session.message_count += 2
    
    # 5. Maintain rolling summary
    await maintain_rolling_summary(session, student_msg, tutor_msg, db, wrapper)
    
    await db.flush()

def build_fork_primer(
    parent_session: ChatSession,
    origin_message: ChatMessage,
    fork_reason: str,
) -> str:
    """
    Builds the seed context for a newly forked session. Short by design.
    """
    summary = parent_session.rolling_summary or "No summary available."
    return f"""[Session Context Summary]
{summary}

[The message that prompted this fork]
Student asked: {origin_message.content}

[Why the tutor suggested exploring this separately]
Fork reason: {fork_reason}

The student has chosen to explore this topic in a new, focused thread."""

async def create_fork_session(
    parent_session: ChatSession,
    origin_message_id: uuid.UUID,
    fork_topic: str,
    fork_reason: str,
    db: AsyncSession,
) -> ChatSession:
    """
    Creates a new ChatSession seeded with a fork primer.
    """
    # 1. Fetch origin message
    origin_message = await db.scalar(
        select(ChatMessage)
        .where(ChatMessage.id == origin_message_id)
        .where(ChatMessage.session_id == parent_session.id)
    )
    if not origin_message:
        raise ValueError("Origin message not found or does not belong to parent session")
        
    # 2. Build primer
    primer = build_fork_primer(parent_session, origin_message, fork_reason)
    
    # 3. Create new session
    new_session = ChatSession(
        student_id=parent_session.student_id,
        offering_id=parent_session.offering_id,
        parent_session_id=parent_session.id,
        fork_origin_message_id=origin_message.id,
        fork_reason=fork_reason,
        title=fork_topic[:100] if fork_topic else f"Fork of {parent_session.title or 'Session'}",
        rolling_summary=primer,
        message_count=0,
        last_gemini_interaction_id=None
    )
    
    db.add(new_session)
    await db.flush()
    return new_session
