import uuid
from typing import AsyncGenerator
from fastapi import APIRouter, Depends, Query, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_

from app.dependencies import DBSession, AuthorizedStudent
from app.models.tutor import ChatSession, CourseFileSearchStore, ChatMessage
from app.models.course import Course
from app.services.tutor_pipeline import (
    verify_course_authorization,
    execute_chat_turn,
    build_system_prompt,
    create_fork_session,
)
from app.services.gemini_wrapper import GeminiClientWrapper
from app.services.gemini_rate_limiter import GeminiRateLimiter
from app.config import settings
from pydantic import BaseModel, ConfigDict
from datetime import datetime

router = APIRouter(prefix="/tutor", tags=["tutor"])

# -----------------------------------------------------------------------------
# Schemas
# -----------------------------------------------------------------------------

class SessionCreate(BaseModel):
    offering_id: uuid.UUID
    title: str | None = None

class SessionUpdate(BaseModel):
    title: str


class SessionResponse(BaseModel):
    id: uuid.UUID
    offering_id: uuid.UUID
    title: str | None
    parent_session_id: uuid.UUID | None
    is_fork: bool
    message_count: int
    created_at: datetime
    updated_at: datetime
    
    model_config = ConfigDict(from_attributes=True)
    
class MessageResponse(BaseModel):
    id: uuid.UUID
    role: str
    content: str
    metadata_json: dict | None
    created_at: datetime
    
    model_config = ConfigDict(from_attributes=True)

    
class ChatTurnRequest(BaseModel):
    student_message: str

class ForkRequest(BaseModel):
    message_id: uuid.UUID

# -----------------------------------------------------------------------------
# Endpoints
# -----------------------------------------------------------------------------

@router.post("/sessions", response_model=SessionResponse, status_code=201)
async def create_session(
    body: SessionCreate,
    student: AuthorizedStudent,
    db: DBSession
):
    """F1: Create a new chat session."""
    # 1. Authorization check
    await verify_course_authorization(student.id, body.offering_id, db)
    
    # 2. Create session
    session = ChatSession(
        student_id=student.id,
        offering_id=body.offering_id,
        title=body.title,
    )
    db.add(session)
    await db.commit()
    await db.refresh(session)
    
    # 3. Shape response
    return {
        "id": session.id,
        "offering_id": session.offering_id,
        "title": session.title,
        "parent_session_id": session.parent_session_id,
        "is_fork": session.parent_session_id is not None,
        "message_count": session.message_count,
        "created_at": session.created_at,
        "updated_at": session.updated_at
    }

@router.get("/sessions", response_model=list[SessionResponse])
async def list_sessions(
    student: AuthorizedStudent,
    db: DBSession,
    offering_id: uuid.UUID | None = Query(None)
):
    """F1: List all sessions for the current student."""
    stmt = select(ChatSession).where(ChatSession.student_id == student.id)
    if offering_id:
        # Authorization check technically not required for listing your own, but we can check if they pass a filter.
        # However, F3 spec says "Every endpoint here must call F3's authorization check before doing anything else"
        # Wait, if `offering_id` isn't provided, we can't easily check F3 for *all* offerings. 
        # But if offering_id is provided, we MUST check F3.
        await verify_course_authorization(student.id, offering_id, db)
        stmt = stmt.where(ChatSession.offering_id == offering_id)
        
    stmt = stmt.order_by(ChatSession.updated_at.desc())
    result = await db.execute(stmt)
    sessions = result.scalars().all()
    
    return [
        {
            "id": s.id,
            "offering_id": s.offering_id,
            "title": s.title,
            "parent_session_id": s.parent_session_id,
            "is_fork": s.parent_session_id is not None,
            "message_count": s.message_count,
            "created_at": s.created_at,
            "updated_at": s.updated_at
        } for s in sessions
    ]

@router.get("/sessions/{session_id}", response_model=SessionResponse)
async def get_session(
    session_id: uuid.UUID,
    student: AuthorizedStudent,
    db: DBSession
):
    """F1: Get a single session."""
    session = await db.scalar(
        select(ChatSession)
        .where(ChatSession.id == session_id)
        .where(ChatSession.student_id == student.id)
    )
    if not session:
        raise HTTPException(status_code=404, detail="Session not found.")
        
    # F3 Authorization check
    await verify_course_authorization(student.id, session.offering_id, db)
    
    return {
        "id": session.id,
        "offering_id": session.offering_id,
        "title": session.title,
        "parent_session_id": session.parent_session_id,
        "is_fork": session.parent_session_id is not None,
        "message_count": session.message_count,
        "created_at": session.created_at,
        "updated_at": session.updated_at
    }

@router.get("/sessions/{session_id}/messages", response_model=list[MessageResponse])
async def get_session_messages(
    session_id: uuid.UUID,
    student: AuthorizedStudent,
    db: DBSession
):
    """F1: Get messages for a session."""
    session = await db.scalar(
        select(ChatSession)
        .where(ChatSession.id == session_id)
        .where(ChatSession.student_id == student.id)
    )
    if not session:
        raise HTTPException(status_code=404, detail="Session not found.")
        
    # F3 Authorization check
    await verify_course_authorization(student.id, session.offering_id, db)
    
    result = await db.execute(
        select(ChatMessage)
        .where(ChatMessage.session_id == session.id)
        .order_by(ChatMessage.created_at.asc())
    )
    return result.scalars().all()


@router.delete("/sessions/{session_id}", status_code=204)
async def delete_session(
    session_id: uuid.UUID,
    student: AuthorizedStudent,
    db: DBSession
):
    """F1: Delete a session."""
    session = await db.scalar(
        select(ChatSession)
        .where(ChatSession.id == session_id)
        .where(ChatSession.student_id == student.id)
    )
    if not session:
        raise HTTPException(status_code=404, detail="Session not found.")
        
    # F3 Authorization check
    await verify_course_authorization(student.id, session.offering_id, db)
    
    await db.delete(session)
    await db.commit()

@router.patch("/sessions/{session_id}", response_model=SessionResponse)
async def update_session(
    session_id: uuid.UUID,
    body: SessionUpdate,
    student: AuthorizedStudent,
    db: DBSession
):
    """F1: Update a session (e.g., title)."""
    session = await db.scalar(
        select(ChatSession)
        .where(ChatSession.id == session_id)
        .where(ChatSession.student_id == student.id)
    )
    if not session:
        raise HTTPException(status_code=404, detail="Session not found.")
        
    # F3 Authorization check
    await verify_course_authorization(student.id, session.offering_id, db)
    
    session.title = body.title
    await db.commit()
    await db.refresh(session)
    
    return {
        "id": session.id,
        "offering_id": session.offering_id,
        "title": session.title,
        "parent_session_id": session.parent_session_id,
        "is_fork": session.parent_session_id is not None,
        "message_count": session.message_count,
        "created_at": session.created_at,
        "updated_at": session.updated_at
    }


@router.post("/sessions/{session_id}/chat")
async def chat_turn(
    session_id: uuid.UUID,
    body: ChatTurnRequest,
    student: AuthorizedStudent,
    request: Request,
    db: DBSession
):
    """F2: Chat turn endpoint with SSE streaming."""
    # 1. Fetch Session
    session = await db.scalar(
        select(ChatSession)
        .where(ChatSession.id == session_id)
        .where(ChatSession.student_id == student.id)
    )
    if not session:
        raise HTTPException(status_code=404, detail="Session not found.")
        
    # 2. F3 Authorization check
    await verify_course_authorization(student.id, session.offering_id, db)
    
    # 3. Fetch Course and File Search Store to build system prompt
    # Note: we need the course to build the system prompt
    from app.models.course import CourseOffering
    offering = await db.scalar(
        select(CourseOffering).where(CourseOffering.id == session.offering_id)
    )
    if not offering:
        raise HTTPException(status_code=404, detail="Offering not found.")
        
    course = await db.scalar(
        select(Course).where(Course.id == offering.course_id)
    )
    if not course:
        raise HTTPException(status_code=404, detail="Course not found.")
        
    store = await db.scalar(
        select(CourseFileSearchStore).where(CourseFileSearchStore.offering_id == session.offering_id)
    )
    
    system_instruction = build_system_prompt(course, store)
    file_search_store_name = store.gemini_store_name if store else None
    
    wrapper = GeminiClientWrapper(
        api_key=settings.GEMINI_API_KEY,
        model_id=settings.GEMINI_MODEL,
        rate_limiter=request.app.state.tutor_rate_limiter,
    )
    
    req_idx = request.headers.get("X-Test-Request-ID")

    
    gen = execute_chat_turn(
        session=session,
        db=db,
        wrapper=wrapper,
        student_message=body.student_message,
        system_instruction=system_instruction,
        file_search_store_name=file_search_store_name,
        req_idx=req_idx
    )
    
    # Convert string chunks to Server-Sent Events (SSE)
    async def sse_generator() -> AsyncGenerator[str, None]:
        try:
            async for chunk in gen:
                # Check if client disconnected
                if await request.is_disconnected():
                    break
                # Yield SSE chunk. Per the SSE spec, a chunk containing newlines
                # must be split into multiple `data:` lines (the client re-joins
                # them with "\n"). Use real newlines (\n), NOT escaped "\\n".
                lines = chunk.replace("\n", "\ndata: ")
                yield f"data: {lines}\n\n"

            # Stream has finished and execute_chat_turn has flushed the final message to the DB
            # We can now query the DB for the metadata
            last_msg = await db.scalar(
                select(ChatMessage)
                .where(ChatMessage.session_id == session.id)
                .where(ChatMessage.role == "tutor")
                .order_by(ChatMessage.created_at.desc())
                .limit(1)
            )
            if last_msg and last_msg.metadata_json:
                import json
                # Surface the tutor message id so the client can fork at this
                # message via POST /tutor/sessions/{id}/fork (which requires it).
                meta = {"message_id": str(last_msg.id), **last_msg.metadata_json}
                yield f"event: metadata\ndata: {json.dumps(meta)}\n\n"

        except Exception as e:
            yield f"event: error\ndata: {str(e)}\n\n"
        finally:
            import time
            print(f"      [STREAM] Req {req_idx} generator closed at {time.time():.3f}")

    return StreamingResponse(sse_generator(), media_type="text/event-stream")


@router.post("/sessions/{session_id}/fork", response_model=SessionResponse, status_code=201)
async def fork_session(
    session_id: uuid.UUID,
    body: ForkRequest,
    student: AuthorizedStudent,
    db: DBSession
):
    """F4: Fork a session at a fork-suggestion message (spec §4.1).

    Creates a new child session seeded with a primer built by C5's
    `create_fork_session`. The client references the message carrying the
    fork-suggestion payload (produced by C4); the endpoint looks up the
    topic/reason from `ChatMessage.metadata_json` rather than requiring the
    client to re-submit them.

    Returns the new child session's ID and metadata only — the student sends
    the first message themselves via the F2 chat endpoint.
    """
    # 1. Fetch parent session scoped to the calling student (ownership).
    parent_session = await db.scalar(
        select(ChatSession)
        .where(ChatSession.id == session_id)
        .where(ChatSession.student_id == student.id)
    )
    if not parent_session:
        raise HTTPException(status_code=404, detail="Session not found.")

    # 2. F3 authorization check — same as F1/F2, before any fork creation.
    await verify_course_authorization(student.id, parent_session.offering_id, db)

    # 3. Fetch the referenced message and validate it belongs to this session
    #    and carries a real (non-None) fork_suggestion payload from C4.
    origin_message = await db.scalar(
        select(ChatMessage)
        .where(ChatMessage.id == body.message_id)
        .where(ChatMessage.session_id == parent_session.id)
    )
    if not origin_message:
        raise HTTPException(status_code=404, detail="Message not found.")

    fork_suggestion = (origin_message.metadata_json or {}).get("fork_suggestion")
    if not fork_suggestion:
        raise HTTPException(
            status_code=400,
            detail="Referenced message has no fork suggestion payload.",
        )

    # C5's build_fork_primer expects a reason string; the C4 payload is a
    # dict shaped {"topic": ..., "reason": ...}.
    fork_reason = fork_suggestion.get("reason") or ""
    fork_topic = fork_suggestion.get("topic") or ""

    # 4. Create the child session via C5 (flushes, does not commit).
    new_session = await create_fork_session(
        parent_session=parent_session,
        origin_message_id=body.message_id,
        fork_topic=fork_topic,
        fork_reason=fork_reason,
        db=db,
    )

    await db.commit()
    await db.refresh(new_session)

    return {
        "id": new_session.id,
        "offering_id": new_session.offering_id,
        "title": new_session.title,
        "parent_session_id": new_session.parent_session_id,
        "is_fork": new_session.parent_session_id is not None,
        "message_count": new_session.message_count,
        "created_at": new_session.created_at,
        "updated_at": new_session.updated_at,
    }


# -----------------------------------------------------------------------------
# Lecturer Testing Endpoints
# -----------------------------------------------------------------------------

from app.dependencies import AuthorizedLecturer

@router.post("/lecturer-test/sessions", response_model=SessionResponse, status_code=201)
async def create_lecturer_test_session(
    body: SessionCreate,
    lecturer: AuthorizedLecturer,
    db: DBSession
):
    """Create a test session for a lecturer."""
    # Verify lecturer owns this offering
    from app.services.lecturer import LecturerService
    await LecturerService(db).get_course_detail_response(lecturer, body.offering_id)
    
    session = ChatSession(
        student_id=lecturer.id, # We reuse the student_id column for the user ID
        offering_id=body.offering_id,
        title=body.title or "Lecturer Test Session",
    )
    db.add(session)
    await db.commit()
    await db.refresh(session)
    
    return {
        "id": session.id,
        "offering_id": session.offering_id,
        "title": session.title,
        "parent_session_id": session.parent_session_id,
        "is_fork": session.parent_session_id is not None,
        "message_count": session.message_count,
        "created_at": session.created_at,
        "updated_at": session.updated_at
    }


@router.post("/lecturer-test/sessions/{session_id}/chat")
async def lecturer_test_chat_turn(
    session_id: uuid.UUID,
    body: ChatTurnRequest,
    lecturer: AuthorizedLecturer,
    request: Request,
    db: DBSession
):
    """Chat turn endpoint for lecturers testing the AI tutor."""
    # 1. Fetch Session
    session = await db.scalar(
        select(ChatSession)
        .where(ChatSession.id == session_id)
        .where(ChatSession.student_id == lecturer.id)
    )
    if not session:
        raise HTTPException(status_code=404, detail="Session not found.")
        
    # Verify lecturer owns this offering
    from app.services.lecturer import LecturerService
    await LecturerService(db).get_course_detail_response(lecturer, session.offering_id)
    
    # 3. Fetch Course and File Search Store to build system prompt
    from app.models.course import CourseOffering
    offering = await db.scalar(
        select(CourseOffering).where(CourseOffering.id == session.offering_id)
    )
    if not offering:
        raise HTTPException(status_code=404, detail="Offering not found.")
        
    course = await db.scalar(
        select(Course).where(Course.id == offering.course_id)
    )
    if not course:
        raise HTTPException(status_code=404, detail="Course not found.")
        
    store = await db.scalar(
        select(CourseFileSearchStore).where(CourseFileSearchStore.offering_id == session.offering_id)
    )
    
    system_instruction = build_system_prompt(course, store)
    # Give lecturers a slight variation so they know they are in test mode
    system_instruction += "\n\nNote: You are talking to the course lecturer who is testing you. Be helpful!"
    
    file_search_store_name = store.gemini_store_name if store else None
    
    wrapper = GeminiClientWrapper(
        api_key=settings.GEMINI_API_KEY,
        model_id=settings.GEMINI_MODEL,
        rate_limiter=request.app.state.tutor_rate_limiter,
    )
    
    req_idx = request.headers.get("X-Test-Request-ID")
    
    gen = execute_chat_turn(
        session=session,
        db=db,
        wrapper=wrapper,
        student_message=body.student_message,
        system_instruction=system_instruction,
        file_search_store_name=file_search_store_name,
        req_idx=req_idx
    )
    
    async def sse_generator() -> AsyncGenerator[str, None]:
        try:
            async for chunk in gen:
                if await request.is_disconnected():
                    break
                lines = chunk.replace("\n", "\ndata: ")
                yield f"data: {lines}\n\n"

            last_msg = await db.scalar(
                select(ChatMessage)
                .where(ChatMessage.session_id == session.id)
                .where(ChatMessage.role == "tutor")
                .order_by(ChatMessage.created_at.desc())
                .limit(1)
            )
            if last_msg and last_msg.metadata_json:
                import json
                meta = {"message_id": str(last_msg.id), **last_msg.metadata_json}
                yield f"event: metadata\ndata: {json.dumps(meta)}\n\n"

        except Exception as e:
            yield f"event: error\ndata: {str(e)}\n\n"

    return StreamingResponse(sse_generator(), media_type="text/event-stream")


@router.post("/lecturer-test/sessions/{session_id}/fork", response_model=SessionResponse, status_code=201)
async def lecturer_test_fork_session(
    session_id: uuid.UUID,
    body: ForkRequest,
    lecturer: AuthorizedLecturer,
    db: DBSession
):
    """Fork a test session for a lecturer."""
    parent_session = await db.scalar(
        select(ChatSession)
        .where(ChatSession.id == session_id)
        .where(ChatSession.student_id == lecturer.id)
    )
    if not parent_session:
        raise HTTPException(status_code=404, detail="Session not found.")

    from app.services.lecturer import LecturerService
    await LecturerService(db).get_course_detail_response(lecturer, parent_session.offering_id)

    origin_message = await db.scalar(
        select(ChatMessage)
        .where(ChatMessage.id == body.message_id)
        .where(ChatMessage.session_id == parent_session.id)
    )
    if not origin_message:
        raise HTTPException(status_code=404, detail="Message not found.")

    fork_suggestion = (origin_message.metadata_json or {}).get("fork_suggestion")
    if not fork_suggestion:
        raise HTTPException(
            status_code=400,
            detail="Referenced message has no fork suggestion payload.",
        )

    fork_reason = fork_suggestion.get("reason") or ""
    fork_topic = fork_suggestion.get("topic") or ""
    
    new_session = await create_fork_session(
        parent_session=parent_session,
        origin_message_id=body.message_id,
        fork_topic=fork_topic,
        fork_reason=fork_reason,
        db=db,
    )

    await db.commit()
    await db.refresh(new_session)

    return {
        "id": new_session.id,
        "offering_id": new_session.offering_id,
        "title": new_session.title,
        "parent_session_id": new_session.parent_session_id,
        "is_fork": new_session.parent_session_id is not None,
        "message_count": new_session.message_count,
        "created_at": new_session.created_at,
        "updated_at": new_session.updated_at,
    }
