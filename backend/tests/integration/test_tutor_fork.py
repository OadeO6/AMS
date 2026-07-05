"""
Integration tests for F4: Fork endpoint (POST /tutor/sessions/{sessionId}/fork).

Covers the acceptance criteria from ticket F4:
  1. A student can fork their own session at a message carrying a fork suggestion.
  2. F3 authorization is enforced (403 when registration is not approved).
  3. The endpoint rejects (400) a fork request referencing a message with no
     fork-suggestion payload instead of creating a fork from nothing.
  4. A student cannot fork another student's session (404 — no existence leak).
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, get_password_hash
from app.models.course import CourseRegistration
from app.models.tutor import ChatMessage, ChatSession
from app.models.user import User, UserRole


async def _make_student(db_session: AsyncSession, email: str) -> User:
    user = User(
        email=email,
        first_name="Stu",
        last_name="Dent",
        hashed_password=get_password_hash("securepassword123"),
        roles=[UserRole.STUDENT.value],
        is_active=True,
        admission_year=2024,
        admission_session="2024/2025",
        level_offset=0,
    )
    db_session.add(user)
    await db_session.flush()
    return user


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(subject=str(user.id))}"}


@pytest.mark.asyncio
async def test_fork_own_session_success(
    async_client: AsyncClient,
    setup_lecturer_data,
    db_session: AsyncSession,
):
    """A student forks their own session at a message with a fork suggestion."""
    student = setup_lecturer_data["student"]
    offering_id = setup_lecturer_data["offering"].id

    session = ChatSession(
        student_id=student.id,
        offering_id=offering_id,
        title="Parent",
        rolling_summary="Parent summary.",
        message_count=2,
    )
    db_session.add(session)
    await db_session.flush()

    now = datetime.now(timezone.utc)
    tutor_msg = ChatMessage(
        session_id=session.id,
        role="tutor",
        content="Let me suggest a fork.",
        metadata_json={
            "prompt_token_count": 10,
            "candidate_token_count": 20,
            "fork_suggestion": {"topic": "Side topic", "reason": "Worth exploring"},
        },
        created_at=now,
    )
    db_session.add(tutor_msg)
    await db_session.commit()

    resp = await async_client.post(
        f"/api/v1/tutor/sessions/{session.id}/fork",
        json={"message_id": str(tutor_msg.id)},
        headers=_headers(student),
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["parent_session_id"] == str(session.id)
    assert body["is_fork"] is True
    assert body["message_count"] == 0
    assert body["offering_id"] == str(offering_id)
    assert body["id"] != str(session.id)


@pytest.mark.asyncio
async def test_fork_rejects_message_without_suggestion(
    async_client: AsyncClient,
    setup_lecturer_data,
    db_session: AsyncSession,
):
    """400 when the referenced message has no fork_suggestion payload."""
    student = setup_lecturer_data["student"]
    offering_id = setup_lecturer_data["offering"].id

    session = ChatSession(
        student_id=student.id,
        offering_id=offering_id,
        title="Parent",
        message_count=2,
    )
    db_session.add(session)
    await db_session.flush()

    now = datetime.now(timezone.utc)
    # metadata_json present but fork_suggestion is None (normal tutor turn).
    tutor_msg = ChatMessage(
        session_id=session.id,
        role="tutor",
        content="Normal reply.",
        metadata_json={
            "prompt_token_count": 10,
            "candidate_token_count": 20,
            "fork_suggestion": None,
        },
        created_at=now,
    )
    db_session.add(tutor_msg)
    await db_session.commit()

    resp = await async_client.post(
        f"/api/v1/tutor/sessions/{session.id}/fork",
        json={"message_id": str(tutor_msg.id)},
        headers=_headers(student),
    )
    assert resp.status_code == 400, resp.text


@pytest.mark.asyncio
async def test_fork_rejects_other_students_session(
    async_client: AsyncClient,
    setup_lecturer_data,
    db_session: AsyncSession,
):
    """A student cannot fork another student's session (404, no existence leak)."""
    owner = setup_lecturer_data["student"]
    offering_id = setup_lecturer_data["offering"].id

    # Second student, also approved for the same offering.
    other = await _make_student(db_session, f"other-{uuid.uuid4().hex[:6]}@example.com")
    db_session.add(
        CourseRegistration(
            student_id=other.id, offering_id=offering_id, status="approved"
        )
    )
    await db_session.flush()

    session = ChatSession(
        student_id=owner.id,
        offering_id=offering_id,
        title="Owner session",
        message_count=2,
    )
    db_session.add(session)
    await db_session.flush()

    now = datetime.now(timezone.utc)
    tutor_msg = ChatMessage(
        session_id=session.id,
        role="tutor",
        content="Suggestion",
        metadata_json={
            "fork_suggestion": {"topic": "T", "reason": "R"},
        },
        created_at=now,
    )
    db_session.add(tutor_msg)
    await db_session.commit()

    resp = await async_client.post(
        f"/api/v1/tutor/sessions/{session.id}/fork",
        json={"message_id": str(tutor_msg.id)},
        headers=_headers(other),
    )
    assert resp.status_code == 404, resp.text


@pytest.mark.asyncio
async def test_fork_enforces_f3_authorization(
    async_client: AsyncClient,
    setup_lecturer_data,
    db_session: AsyncSession,
):
    """403 when the student's registration is not approved (F3 check)."""
    student = setup_lecturer_data["student"]
    offering_id = setup_lecturer_data["offering"].id

    # Flip the existing approved registration to pending so F3 denies access.
    reg = setup_lecturer_data["registration"]
    reg.status = "pending"
    await db_session.commit()

    session = ChatSession(
        student_id=student.id,
        offering_id=offering_id,
        title="Parent",
        message_count=2,
    )
    db_session.add(session)
    await db_session.flush()

    now = datetime.now(timezone.utc)
    tutor_msg = ChatMessage(
        session_id=session.id,
        role="tutor",
        content="Suggestion",
        metadata_json={
            "fork_suggestion": {"topic": "T", "reason": "R"},
        },
        created_at=now,
    )
    db_session.add(tutor_msg)
    await db_session.commit()

    resp = await async_client.post(
        f"/api/v1/tutor/sessions/{session.id}/fork",
        json={"message_id": str(tutor_msg.id)},
        headers=_headers(student),
    )
    assert resp.status_code == 403, resp.text
