import asyncio
import uuid
import pytest
from datetime import datetime, timezone, timedelta
from unittest.mock import MagicMock

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.tutor import ChatSession, ChatMessage, GeminiUsageLog
from app.services.gemini_wrapper import (
    GeminiStreamChunk,
    GeminiStreamResult,
    PreviousInteractionContext,
    SummaryReplayContext,
    FullHistoryContext
)
from app.services.tutor_pipeline import (
    resolve_turn_context,
    maintain_rolling_summary,
    execute_chat_turn
)
from app.config import settings

class MockAsyncGenerator:
    def __init__(self, items):
        self.items = items
        self.idx = 0
        self.closed = False
        
    def __aiter__(self):
        return self
        
    async def __anext__(self):
        if self.idx >= len(self.items):
            raise StopAsyncIteration
        item = self.items[self.idx]
        self.idx += 1
        
        if isinstance(item, Exception):
            raise item
        return item
        
    async def aclose(self):
        self.closed = True

class MockWrapper:
    def __init__(self, streams):
        # A list of lists representing streams to return per call
        self.streams = streams
        self.calls = []
        
    def generate_chat_turn(self, context, system_instruction, db, call_type, session_id, file_search_store_name):
        self.calls.append({
            "context": context,
            "call_type": call_type,
        })
        stream_items = self.streams.pop(0)
        return MockAsyncGenerator(stream_items)

class MockDB:
    def __init__(self, messages=None, logs=None):
        self.messages = messages or []
        self.logs = logs or []
        self.added = []
        
    async def execute(self, stmt):
        class MockResult:
            def __init__(self, msgs):
                self.msgs = msgs
            def scalars(self):
                class MockScalars:
                    def __init__(self, msgs):
                        self.msgs = msgs
                    def all(self):
                        return self.msgs
                return MockScalars(self.msgs)
        return MockResult(self.messages)
        
    async def scalar(self, stmt):
        # Extremely basic mock for scalar depending on table
        stmt_str = str(stmt).lower()
        if "tutor_gemini_usage_log" in stmt_str:
            if self.logs:
                return self.logs[-1].created_at
            return None
        elif "count" in stmt_str:
            return len(self.messages)
        return None
        
    def add(self, obj):
        self.added.append(obj)
        if isinstance(obj, ChatMessage):
            self.messages.append(obj)
        elif isinstance(obj, GeminiUsageLog):
            self.logs.append(obj)
            
    async def flush(self):
        pass


@pytest.mark.asyncio
async def test_resolve_turn_context_retention():
    db = MockDB()
    now = datetime.now(timezone.utc)
    # 1 hour ago is well within default 18h safety margin
    session = ChatSession(
        id=uuid.uuid4(),
        last_gemini_interaction_id="int_123",
        last_interaction_at=now - timedelta(hours=1),
        message_count=20
    )
    
    ctx = await resolve_turn_context(session, db, "Hello")
    assert isinstance(ctx, PreviousInteractionContext)
    assert ctx.last_interaction_id == "int_123"

@pytest.mark.asyncio
async def test_resolve_turn_context_short_session():
    db = MockDB()
    now = datetime.now(timezone.utc)
    # Old interaction, but short session (e.g. 4 messages)
    session = ChatSession(
        id=uuid.uuid4(),
        last_gemini_interaction_id="int_old",
        last_interaction_at=now - timedelta(hours=48),
        message_count=4
    )
    db.messages = [
        ChatMessage(role="student", content="q1", session_id=session.id, created_at=now),
        ChatMessage(role="tutor", content="a1", session_id=session.id, created_at=now),
    ]
    
    ctx = await resolve_turn_context(session, db, "Hello")
    assert isinstance(ctx, FullHistoryContext)
    assert len(ctx.history) == 2
    assert ctx.history[0].parts[0].text == "q1"
    assert ctx.history[1].parts[0].text == "a1"
    
@pytest.mark.asyncio
async def test_resolve_turn_context_summary_fallback():
    db = MockDB()
    now = datetime.now(timezone.utc)
    # Old interaction, long session
    session = ChatSession(
        id=uuid.uuid4(),
        last_gemini_interaction_id="int_old",
        last_interaction_at=now - timedelta(hours=48),
        message_count=20,
        rolling_summary="Summ text"
    )
    
    ctx = await resolve_turn_context(session, db, "Hello")
    assert isinstance(ctx, SummaryReplayContext)
    assert ctx.rolling_summary == "Summ text"


@pytest.mark.asyncio
async def test_execute_chat_turn_success():
    db = MockDB()
    session = ChatSession(
        id=uuid.uuid4(),
        last_gemini_interaction_id=None,
        last_interaction_at=None,
        message_count=0
    )
    
    streams = [
        [
            GeminiStreamChunk(text="Resp 1 "),
            GeminiStreamChunk(text="Resp 2"),
            GeminiStreamResult(
                interaction_id="new_int",
                prompt_token_count=10,
                candidate_token_count=10,
                status_code=200,
                headers={}
            )
        ]
    ]
    wrapper = MockWrapper(streams)
    
    gen = execute_chat_turn(session, db, wrapper, "Hi", "sys")
    chunks = [c async for c in gen]
    
    assert chunks == ["Resp 1 ", "Resp 2"]
    
    # Verify DB persistence
    assert len(db.added) == 2
    assert db.added[0].role == "student"
    assert db.added[0].content == "Hi"
    assert db.added[1].role == "tutor"
    assert db.added[1].content == "Resp 1 Resp 2"
    assert db.added[1].gemini_interaction_id == "new_int"
    
    assert session.last_gemini_interaction_id == "new_int"
    assert session.message_count == 2
    assert "Student: Hi\nTutor: Resp 1 Resp 2" in session.rolling_summary

@pytest.mark.asyncio
async def test_execute_chat_turn_mid_request_fallback():
    db = MockDB()
    now = datetime.now(timezone.utc)
    session = ChatSession(
        id=uuid.uuid4(),
        last_gemini_interaction_id="invalid_int",
        last_interaction_at=now, # Forces PreviousInteractionContext
        message_count=0,
        rolling_summary="Fallback summary"
    )
    
    # First stream fails with 404 (returns result then exception, or just result with 404)
    stream_fail = [
        GeminiStreamResult(
            interaction_id=None,
            prompt_token_count=None,
            candidate_token_count=None,
            status_code=404,
            headers={}
        ),
        ValueError("Should not be hit")
    ]
    
    # Second stream succeeds
    stream_success = [
        GeminiStreamChunk(text="Fallback Resp"),
        GeminiStreamResult(
            interaction_id="fallback_int",
            prompt_token_count=5,
            candidate_token_count=5,
            status_code=200,
            headers={}
        )
    ]
    
    wrapper = MockWrapper([stream_fail, stream_success])
    
    gen = execute_chat_turn(session, db, wrapper, "Hi", "sys")
    chunks = [c async for c in gen]
    
    assert chunks == ["Fallback Resp"]
    assert len(wrapper.calls) == 2
    assert isinstance(wrapper.calls[0]["context"], PreviousInteractionContext)
    assert isinstance(wrapper.calls[1]["context"], SummaryReplayContext)
    
    assert session.last_gemini_interaction_id == "fallback_int"
    assert "Fallback summary\nStudent: Hi" in session.rolling_summary


@pytest.mark.asyncio
async def test_maintain_rolling_summary_compacts():
    db = MockDB()
    session = ChatSession(
        id=uuid.uuid4(),
        message_count=18, # Before turn, 9 pairs. Turn will make it 20 (10 pairs).
        rolling_summary="History..."
    )
    
    # Mock summarizer response
    wrapper = MockWrapper([[
        GeminiStreamChunk(text="New Compacted Summary"),
        GeminiStreamResult(
            interaction_id="sum_int",
            prompt_token_count=10,
            candidate_token_count=10,
            status_code=200,
            headers={}
        )
    ]])
    
    student_msg = ChatMessage(content="msg 19")
    tutor_msg = ChatMessage(content="msg 20")
    
    # We update message_count manually as orchestrator does
    session.message_count += 2 
    
    await maintain_rolling_summary(session, student_msg, tutor_msg, db, wrapper)
    
    assert len(wrapper.calls) == 1
    assert wrapper.calls[0]["call_type"] == "summary"
    assert session.rolling_summary == "New Compacted Summary"
