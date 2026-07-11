# src/app/models/tutor.py
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class ChatSession(Base, TimestampMixin):
    """An isolated tutor conversation between one student and one course offering."""

    __tablename__ = "tutor_chat_sessions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    # --- FK to existing tables ---
    student_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    offering_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("course_offerings.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # --- Session tree (fork support) ---
    parent_session_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tutor_chat_sessions.id", ondelete="SET NULL"), nullable=True
    )
    
    # Note: No FK constraint here per spec to avoid circular dependency in initial migration.
    # Can be added later once both tables exist and are stable.
    fork_origin_message_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )
    fork_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    title: Mapped[str | None] = mapped_column(String(300), nullable=True)

    # --- Gemini interaction state ---
    last_gemini_interaction_id: Mapped[str | None] = mapped_column(String(500), nullable=True)
    last_interaction_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    rolling_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    message_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")

    messages: Mapped[list[ChatMessage]] = relationship("ChatMessage", back_populates="session", lazy="noload")
    
    # Unidirectional relationship to parent to satisfy SA self-ref requirements without adding un-specced children rel
    parent: Mapped[ChatSession | None] = relationship(
        "ChatSession", 
        remote_side="[ChatSession.id]",
        lazy="noload",
        overlaps="parent" # silencing potential SA warnings just in case
    )


class ChatMessage(Base):
    """A single turn in a ChatSession — student, tutor, or tool."""

    __tablename__ = "tutor_chat_messages"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tutor_chat_sessions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    role: Mapped[str] = mapped_column(
        String(20), nullable=False, doc="student | tutor | tool"
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    gemini_interaction_id: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # Stores: tool calls made, citations returned, fork_suggestion payload, token counts
    metadata_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    session: Mapped[ChatSession] = relationship("ChatSession", back_populates="messages", lazy="noload")


class CourseFileSearchStore(Base, TimestampMixin):
    """Tracks the Gemini File Search store for a CourseOffering."""

    __tablename__ = "tutor_course_file_search_stores"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    offering_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("course_offerings.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    gemini_store_name: Mapped[str] = mapped_column(String(500), nullable=False)
    # Reserved for v2 per-course stance overrides (§2) — null means use global default
    system_prompt_override: Mapped[str | None] = mapped_column(Text, nullable=True)


class MaterialIndexStatus(Base, TimestampMixin):
    """Tracks per-material indexing status into File Search."""

    __tablename__ = "tutor_material_index_status"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    material_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("materials.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    offering_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("course_offerings.id", ondelete="CASCADE"), nullable=False, index=True
    )
    source_url: Mapped[str] = mapped_column(String(1000), nullable=False)
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, doc="pending | indexed | failed | stale_needs_reindex | unindexing"
    )
    gemini_document_name: Mapped[str | None] = mapped_column(String(500), nullable=True)
    last_indexed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)


class GeminiUsageLog(Base):
    """Records every outbound Gemini call for quota monitoring and billing projection."""

    __tablename__ = "tutor_gemini_usage_log"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # Intentionally denormalized (no FK constraint) so log rows survive session deletion
    session_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True, index=True)
    call_type: Mapped[str] = mapped_column(
        String(30), nullable=False, doc="chat_turn | summary | outline_tool | ingestion"
    )
    status_code: Mapped[int | None] = mapped_column(Integer, nullable=True)
    was_rate_limited: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    prompt_token_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    candidate_token_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
