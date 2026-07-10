"""Integration tests for the student task listing, submission, and grades workflow.

Validates:
  GET    /student/courses/:id/tasks          -> 200  { tasks: [...] }
  GET    /student/courses/:id/tasks/:id      -> 200  { id, questions: [...], ... }
  POST   /student/courses/:id/tasks/:id/submit -> 201 { message, submission: { id, ... } }
  POST   (duplicate submit)                  -> 400 or 409
  GET    /student/courses/:id/grades         -> 200  { submissions: [...] }
  GET    /student/courses/:id/tasks/:unknown -> 404
"""

import uuid
import pytest
from datetime import datetime, timezone, timedelta
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.task import Task, Question


@pytest.mark.asyncio
async def test_student_tasks_submissions_grades(
    async_client: AsyncClient,
    get_auth_headers,
    setup_lecturer_data,
    db_session: AsyncSession,
):
    student_headers = await get_auth_headers(
        setup_lecturer_data["student"].email, "securepassword123"
    )
    offering_id = setup_lecturer_data["offering"].id
    due = datetime.now(timezone.utc) + timedelta(days=7)

    # Set up: published task with questions directly in DB
    task = Task(
        offering_id=offering_id,
        title="Midterm",
        due_date=due,
        ai_grading=False,
        status="published",
    )
    db_session.add(task)
    await db_session.flush()

    main_q = Question(task_id=task.id, text="Q1", score=0.0)
    db_session.add(main_q)
    await db_session.flush()

    sub_q = Question(
        task_id=task.id,
        text="Q1a",
        score=10.0,
        parent_question_id=main_q.id,
    )
    db_session.add(sub_q)
    await db_session.commit()

    # ------------------------------------------------------------------ #
    # 1. List tasks — expect { tasks: [...] }
    # ------------------------------------------------------------------ #
    resp = await async_client.get(
        f"/api/v1/student/courses/{offering_id}/tasks", headers=student_headers
    )
    assert resp.status_code == 200
    body = resp.json()
    assert "tasks" in body
    assert len(body["tasks"]) == 1

    # ------------------------------------------------------------------ #
    # 2. Get task detail — expect questions array
    # ------------------------------------------------------------------ #
    resp = await async_client.get(
        f"/api/v1/student/courses/{offering_id}/tasks/{task.id}",
        headers=student_headers,
    )
    assert resp.status_code == 200
    body = resp.json()
    assert "questions" in body

    # ------------------------------------------------------------------ #
    # 3. Submit task (file_url)
    # ------------------------------------------------------------------ #
    payload = {"file_url": "s3://bucket/student_submission.pdf"}
    resp = await async_client.post(
        f"/api/v1/student/courses/{offering_id}/tasks/{task.id}/submit",
        json=payload,
        headers=student_headers,
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert "message" in body
    assert "submission" in body
    assert "id" in body["submission"]

    # ------------------------------------------------------------------ #
    # 4. Duplicate submission should be rejected
    # ------------------------------------------------------------------ #
    resp = await async_client.post(
        f"/api/v1/student/courses/{offering_id}/tasks/{task.id}/submit",
        json=payload,
        headers=student_headers,
    )
    assert resp.status_code in (400, 409)

    # ------------------------------------------------------------------ #
    # 5. View grades — expect { grades: [...] }
    # ------------------------------------------------------------------ #
    resp = await async_client.get(
        f"/api/v1/student/courses/{offering_id}/grades", headers=student_headers
    )
    assert resp.status_code == 200
    assert "grades" in resp.json()

    # ------------------------------------------------------------------ #
    # 6. Unknown task → 404
    # ------------------------------------------------------------------ #
    resp = await async_client.get(
        f"/api/v1/student/courses/{offering_id}/tasks/{uuid.uuid4()}",
        headers=student_headers,
    )
    assert resp.status_code == 404
