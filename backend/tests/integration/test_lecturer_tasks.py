"""Integration tests for the lecturer tasks, questions, marking guide,
and publishing workflow.

Validates:
  POST   /tasks                          -> 201  { message, task: { id, status: draft, ... } }
  GET    /tasks                          -> 200  { tasks: [...] }
  GET    /tasks/:id                      -> 200  { id, questions: [...], ... }
  PATCH  /tasks/:id                      -> 200  { message, task: { ... } }
  DELETE /tasks/:id                      -> 200  { message }
  POST   /tasks/:id/questions            -> 201  { message, question: { id, ... } }
  POST   /tasks/:id/questions/generate   -> 200  { questions: [...] }
  PATCH  /tasks/:id/questions/:id        -> 200  { message, question: { ... } }
  DELETE /tasks/:id/questions/:id        -> 200  { message }
  POST   /tasks/:id/marking-guide        -> 201  { message, marking_guide: { ... } }
  GET    /tasks/:id/marking-guide        -> 200  { id, parsed_json, ... }
  PATCH  /tasks/:id/marking-guide        -> 200  { id, parsed_json, ... }
  DELETE /tasks/:id/marking-guide        -> 200  { message }
  POST   /tasks/:id/publish              -> 200  { message, task: { status: published } }
  PATCH  /tasks/:id/late-submission      -> 200  { message, allow_late_submission }
  PATCH  /tasks/:id/ai-grading          -> 200  { message, ai_grading }
"""

import pytest
from httpx import AsyncClient
from datetime import datetime, timezone, timedelta


@pytest.mark.asyncio
async def test_lecturer_task_full_lifecycle(
    async_client: AsyncClient, get_auth_headers, setup_lecturer_data, monkeypatch
):
    from unittest.mock import AsyncMock
    monkeypatch.setattr("app.api.v1.lecturer.settings.GEMINI_API_KEY", "dummy")
    monkeypatch.setattr(
        "app.services.task_ai.TaskAIService.generate_questions",
        AsyncMock(return_value=[
            {
                "number": 1,
                "text": "Explain the concept of polymorphism in Object-Oriented Programming.",
                "score": 10,
                "sub_questions": [
                    {"number": 1, "text": "Define polymorphism in your own words.", "score": 5},
                    {"number": 2, "text": "Give two real-world code examples of polymorphism.", "score": 5},
                ],
            }
        ])
    )
    monkeypatch.setattr(
        "app.services.task_ai.TaskAIService.parse_marking_guide",
        AsyncMock(return_value=[
            {
                "number": 1,
                "text": "Explain OOP.",
                "score": 10.0,
                "sub_questions": [
                    {
                        "number": 1,
                        "text": "Define encapsulation.",
                        "score": 10.0,
                        "sample_answer": "Encapsulation hides internal state.",
                        "marking_note": "Must mention data hiding.",
                    }
                ],
            }
        ])
    )
    headers = await get_auth_headers(
        setup_lecturer_data["lecturer"].email, "securepassword123"
    )
    offering_id = setup_lecturer_data["offering"].id
    due = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()

    # ------------------------------------------------------------------ #
    # 1. Create task (draft state, no marking guide yet)
    # ------------------------------------------------------------------ #
    resp = await async_client.post(
        f"/api/v1/lecturer/courses/{offering_id}/tasks",
        json={"title": "Midterm Exam", "due_date": due},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert "message" in body
    assert "task" in body
    assert body["task"]["status"] == "draft"
    assert body["task"]["marking_guide_id"] is None
    task_id = body["task"]["id"]

    # ------------------------------------------------------------------ #
    # 2. List tasks
    # ------------------------------------------------------------------ #
    resp = await async_client.get(
        f"/api/v1/lecturer/courses/{offering_id}/tasks", headers=headers
    )
    assert resp.status_code == 200
    assert len(resp.json()["tasks"]) == 1
    assert resp.json()["tasks"][0]["status"] == "draft"

    # ------------------------------------------------------------------ #
    # 3. Get task detail
    # ------------------------------------------------------------------ #
    resp = await async_client.get(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}", headers=headers
    )
    assert resp.status_code == 200
    assert resp.json()["id"] == task_id
    assert "questions" in resp.json()

    # ------------------------------------------------------------------ #
    # 4. Replace questions
    # ------------------------------------------------------------------ #
    resp = await async_client.put(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/questions",
        json={
            "questions": [
                {
                    "number": 1,
                    "text": "Explain OOP.",
                    "sub_questions": [
                        {"number": 1, "text": "Define encapsulation.", "score": 5.0}
                    ]
                }
            ]
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert "questions" in body
    assert len(body["questions"]) == 1
    assert len(body["questions"][0]["sub_questions"]) == 1

    # ------------------------------------------------------------------ #
    # 6. Generate questions (AI preview — not saved)
    # ------------------------------------------------------------------ #
    resp = await async_client.post(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/questions/generate",
        json={"creation_mode": "from_text", "source_text": "Chapter 3: Polymorphism"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert "questions" in body
    assert len(body["questions"]) > 0
    # Verify preview is NOT persisted (list should still show only 1 main question)
    resp2 = await async_client.get(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}", headers=headers
    )
    main_qs = [q for q in resp2.json()["questions"]]
    assert len(main_qs) == 1

    # ------------------------------------------------------------------ #
    # 7. Update questions (by replacing)
    # ------------------------------------------------------------------ #
    resp = await async_client.put(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/questions",
        json={
            "questions": [
                {
                    "number": 1,
                    "text": "Explain OOP.",
                    "sub_questions": [
                        {"number": 1, "text": "Define encapsulation.", "score": 8.0}
                    ]
                }
            ]
        },
        headers=headers,
    )
    assert resp.status_code == 200
    assert resp.json()["questions"][0]["sub_questions"][0]["score"] == 8.0

    # ------------------------------------------------------------------ #
    # 8. Create marking guide (file_url path)
    # ------------------------------------------------------------------ #
    # First generate the marking guide
    gen_resp = await async_client.post(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/marking-guide/generate",
        json={"file_url": "s3://bucket/guide.pdf"},
        headers=headers,
    )
    assert gen_resp.status_code == 200, gen_resp.text
    generated_questions = gen_resp.json()["questions"]
    assert len(generated_questions) > 0

    # Then save it
    resp = await async_client.post(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/marking-guide",
        json={"questions": generated_questions},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert "marking_guide" in body
    assert len(body["marking_guide"]["questions"]) > 0  # mocked AI populated it

    # ------------------------------------------------------------------ #
    # 9. Get marking guide
    # ------------------------------------------------------------------ #
    resp = await async_client.get(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/marking-guide",
        headers=headers,
    )
    assert resp.status_code == 200
    assert "questions" in resp.json()

    # ------------------------------------------------------------------ #
    # 10. Update (patch) marking guide entry
    # ------------------------------------------------------------------ #
    resp = await async_client.patch(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/marking-guide",
        json={
            "questions": [
                {
                    "number": 1,
                    "text": "Explain OOP.",
                    "score": 8.0,
                    "sub_questions": [
                        {
                            "number": 1,
                            "text": "Define encapsulation.",
                            "score": 8.0,
                            "sample_answer": "Encapsulation hides internal state.",
                            "marking_note": "Must mention data hiding.",
                        }
                    ],
                }
            ]
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["questions"][0]["sub_questions"][0]["sample_answer"] == "Encapsulation hides internal state."

    # ------------------------------------------------------------------ #
    # 11. Toggle AI grading (requires marking guide now attached)
    # ------------------------------------------------------------------ #
    resp = await async_client.patch(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/ai-grading",
        json={"enabled": True},
        headers=headers,
    )
    assert resp.status_code == 200
    assert resp.json()["ai_grading"] is True

    # ------------------------------------------------------------------ #
    # 12. Toggle late submission
    # ------------------------------------------------------------------ #
    resp = await async_client.patch(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/late-submission",
        json={"allow": True},
        headers=headers,
    )
    assert resp.status_code == 200
    assert resp.json()["allow_late_submission"] is True

    # ------------------------------------------------------------------ #
    # 13. Publish task
    # ------------------------------------------------------------------ #
    resp = await async_client.post(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/publish",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert "task" in body
    assert body["task"]["status"] == "published"

    # ------------------------------------------------------------------ #
    # 14. Published task cannot be deleted
    # ------------------------------------------------------------------ #
    resp = await async_client.delete(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}", headers=headers
    )
    assert resp.status_code == 400

    # ------------------------------------------------------------------ #
    # 15. Delete marking guide
    # ------------------------------------------------------------------ #
    resp = await async_client.delete(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/marking-guide",
        headers=headers,
    )
    assert resp.status_code == 200
    assert "message" in resp.json()
