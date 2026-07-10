"""Integration tests for the lecturer submissions and grading workflow.

Validates:
  GET    /tasks/:id/submissions                    -> 200  { submissions: [...] }
  GET    /tasks/:id/submissions?is_late=true        -> 200  (filtered)
  GET    /tasks/:id/submissions/:id                -> 200  { id, grading_status, ... }
  PATCH  /tasks/:id/submissions/:id/grade          -> 200  { message, submission: { ... } }
  POST   /tasks/:id/submissions/approve-ai-grades  -> 200  { message, approved: N }
"""

import uuid
import pytest
from httpx import AsyncClient
from datetime import datetime, timezone, timedelta
from app.models.task import Task, Question, Submission
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.mark.asyncio
async def test_lecturer_submissions_and_grading(
    async_client: AsyncClient,
    get_auth_headers,
    setup_lecturer_data,
    db_session: AsyncSession,
):
    headers = await get_auth_headers(
        setup_lecturer_data["lecturer"].email, "securepassword123"
    )
    offering_id = setup_lecturer_data["offering"].id
    student_id = setup_lecturer_data["student"].id

    due = datetime.now(timezone.utc) + timedelta(days=7)

    # Create a published Task directly in the DB
    task = Task(
        offering_id=offering_id,
        title="DB Task",
        due_date=due,
        ai_grading=False,
        status="published",
    )
    db_session.add(task)
    await db_session.flush()

    # Main question + sub-question
    main_q = Question(task_id=task.id, text="Main Q", score=0.0)
    db_session.add(main_q)
    await db_session.flush()

    sub_q = Question(
        task_id=task.id, text="Sub Q", score=10.0, parent_question_id=main_q.id
    )
    db_session.add(sub_q)
    await db_session.flush()

    # Create two submissions
    sub = Submission(
        task_id=task.id,
        student_id=student_id,
        submitted_at=datetime.now(timezone.utc),
        grading_status="ungraded",
        is_late=False,
        file_url="s3://bucket/sub1.pdf",
    )
    sub_late = Submission(
        task_id=task.id,
        student_id=student_id,
        submitted_at=datetime.now(timezone.utc),
        grading_status="ai_graded",
        is_late=True,
        file_url="s3://bucket/sub2.pdf",
    )
    db_session.add(sub)
    db_session.add(sub_late)
    await db_session.commit()

    # ------------------------------------------------------------------ #
    # 1. List submissions — expect both
    # ------------------------------------------------------------------ #
    resp = await async_client.get(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task.id}/submissions",
        headers=headers,
    )
    assert resp.status_code == 200
    body = resp.json()
    assert "submissions" in body
    assert len(body["submissions"]) == 2

    # ------------------------------------------------------------------ #
    # 2. Filter late submissions
    # ------------------------------------------------------------------ #
    resp = await async_client.get(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task.id}/submissions?is_late=true",
        headers=headers,
    )
    assert resp.status_code == 200
    assert len(resp.json()["submissions"]) == 1
    assert resp.json()["submissions"][0]["is_late"] is True

    # ------------------------------------------------------------------ #
    # 3. Get specific submission
    # ------------------------------------------------------------------ #
    resp = await async_client.get(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task.id}/submissions/{sub.id}",
        headers=headers,
    )
    assert resp.status_code == 200
    assert "id" in resp.json()

    # ------------------------------------------------------------------ #
    # 4. Grade submission (manual — writes sub_question_grade records)
    # ------------------------------------------------------------------ #
    grade_payload = {
        "grades": [
            {"sub_question_id": str(sub_q.id), "real_score": 8.5, "feedback": "Good"}
        ]
    }
    resp = await async_client.patch(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task.id}/submissions/{sub.id}/grade",
        json=grade_payload,
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert "message" in body
    assert "submission" in body
    assert body["submission"]["grading_status"] == "manually_adjusted"
    assert body["submission"]["total_score"] == 8.5

    # ------------------------------------------------------------------ #
    # 5. Approve AI grades
    # ------------------------------------------------------------------ #
    resp = await async_client.post(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task.id}/submissions/approve-ai-grades",
        json={"submission_ids": [str(sub_late.id)]},
        headers=headers,
    )
    assert resp.status_code == 200
    body = resp.json()
    assert "message" in body
    assert "approved" in body
    assert body["approved"] == 1
