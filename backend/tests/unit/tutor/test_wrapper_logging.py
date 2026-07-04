import asyncio
import pytest
from unittest.mock import MagicMock
import uuid
import os
import sys

sys.path.insert(0, os.path.abspath("src"))

from app.services.gemini_wrapper import (
    GeminiClientWrapper, 
    PreviousInteractionContext
)
from app.services.gemini_rate_limiter import GeminiRateLimiter
from app.models.tutor import GeminiUsageLog

class MockAsyncSession:
    def __init__(self):
        self.added = []
        
    def add(self, obj):
        self.added.append(obj)
        
    async def flush(self):
        pass

class MockChunk:
    def __init__(self, text="mock"):
        self.text = text
        self.interaction_id = "int_123"
        class Usage:
            prompt_token_count = 10
            candidates_token_count = 20
        self.usage_metadata = Usage()

class MockAsyncStream:
    def __init__(self):
        pass
    async def __aiter__(self):
        yield MockChunk()

class MockInteractions:
    async def create(self, **kwargs):
        return MockAsyncStream()

class MockAio:
    def __init__(self):
        self.interactions = MockInteractions()

class MockClient:
    def __init__(self):
        self.aio = MockAio()

@pytest.mark.asyncio
async def test_wrapper_logging_integration():
    db = MockAsyncSession()
    limiter = GeminiRateLimiter()
    limiter.start()
    
    wrapper = GeminiClientWrapper(api_key="mock", model_id="gemini-mock", rate_limiter=limiter)
    wrapper.client = MockClient()
    
    session_id = uuid.uuid4()
    ctx = PreviousInteractionContext(last_interaction_id="prev", student_message="Hello")
    
    # 1. Chat turn
    gen = wrapper.generate_chat_turn(
        context=ctx, 
        system_instruction="sys", 
        db=db, 
        call_type="chat_turn", 
        session_id=session_id
    )
    [item async for item in gen]
    
    # 2. Outline tool call (simulated)
    gen2 = wrapper.generate_chat_turn(
        context=ctx, 
        system_instruction="sys", 
        db=db, 
        call_type="outline_tool", 
        session_id=session_id
    )
    [item async for item in gen2]
    
    # 3. Ingestion call (simulated)
    gen3 = wrapper.generate_chat_turn(
        context=ctx, 
        system_instruction="sys", 
        db=db, 
        call_type="ingestion", 
        session_id=session_id
    )
    [item async for item in gen3]
    
    limiter.stop()
    
    assert len(db.added) == 3
    for log in db.added:
        assert isinstance(log, GeminiUsageLog)
        assert log.session_id == session_id
        assert log.status_code == 200
        assert log.was_rate_limited is False
        assert log.prompt_token_count == 10
        assert log.candidate_token_count == 20
        
    call_types = [log.call_type for log in db.added]
    assert call_types == ["chat_turn", "outline_tool", "ingestion"]
