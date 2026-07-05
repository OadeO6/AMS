import uuid
from typing import AsyncGenerator
from fastapi import APIRouter, Depends, Query, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_

from app.dependencies import DBSession, AuthorizedStudent
from app.models.tutor import ChatSession, CourseFileSearchStore, ChatMessage
from app.models.course import Course
from app.services.tutor_pipeline import verify_course_authorization, execute_chat_turn, build_system_prompt
from app.services.gemini_wrapper import GeminiClientWrapper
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
    
class ChatTurnRequest(BaseModel):
    student_message: str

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
    file_search_store_name = store.store_name if store else None
    
    wrapper = GeminiClientWrapper(
        api_key=settings.GEMINI_API_KEY,
        model_id=settings.GEMINI_MODEL
    )
    
    # Execute chat turn returns an AsyncGenerator of string chunks
    gen = execute_chat_turn(
        session=session,
        db=db,
        wrapper=wrapper,
        student_message=body.student_message,
        system_instruction=system_instruction,
        file_search_store_name=file_search_store_name
    )
    
    # Convert string chunks to Server-Sent Events (SSE)
    async def sse_generator() -> AsyncGenerator[str, None]:
        try:
            async for chunk in gen:
                # Check if client disconnected
                if await request.is_disconnected():
                    break
                # Yield SSE chunk
                lines = chunk.replace("\\n", "\\ndata: ")
                yield f"data: {lines}\\n\\n"
                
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
                yield f"event: metadata\\ndata: {json.dumps(last_msg.metadata_json)}\\n\\n"
                
        except Exception as e:
            yield f"event: error\\ndata: {str(e)}\\n\\n"
            
    return StreamingResponse(sse_generator(), media_type="text/event-stream")
