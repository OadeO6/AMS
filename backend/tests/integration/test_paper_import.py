"""Integration tests for paper-to-digital imports (attendance registers & CA mark sheets)."""

from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient


async def _setup(async_client, get_auth_headers, setup_lecturer_data, db_session):
    student = setup_lecturer_data["student"]
    student.matric_num = "LSU/21/0042"
    db_session.add(student)
    await db_session.commit()
    headers = await get_auth_headers(setup_lecturer_data["lecturer"].email, "securepassword123")
    return headers, setup_lecturer_data["offering"].id, student.id


@pytest.mark.asyncio
async def test_attendance_register_csv_import(async_client: AsyncClient, get_auth_headers, setup_lecturer_data, db_session):
    headers, offering_id, student_id = await _setup(async_client, get_auth_headers, setup_lecturer_data, db_session)
    sched = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
    resp = await async_client.post(
        f"/api/v1/lecturer/courses/{offering_id}/sessions",
        json={"title": "Week 1", "scheduled_at": sched}, headers=headers,
    )
    session_id = resp.json()["session"]["id"]

    csv_bytes = b"S/N,Matric No,Name,Signature\n1, lsu/21/0042 ,Test Student,signed\n2,LSU/99/0001,Stranger,signed\n"
    resp = await async_client.post(
        f"/api/v1/lecturer/courses/{offering_id}/sessions/{session_id}/attendance/import/preview",
        files={"file": ("register.csv", csv_bytes, "text/csv")}, headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["source"] == "tabular"
    assert body["matched"] == 1 and body["issues"] == 1
    ok = body["rows"][0]
    assert ok["student_id"] == str(student_id) and ok["status"] == "present" and ok["issue"] is None
    assert "not enrolled" in body["rows"][1]["issue"]
    assert body["missing_students"] == []

    # Unsupported type rejected
    resp = await async_client.post(
        f"/api/v1/lecturer/courses/{offering_id}/sessions/{session_id}/attendance/import/preview",
        files={"file": ("register.txt", b"x", "text/plain")}, headers=headers,
    )
    assert resp.status_code in (400, 422)


@pytest.mark.asyncio
async def test_mark_sheet_csv_import(async_client: AsyncClient, get_auth_headers, setup_lecturer_data, db_session):
    headers, offering_id, student_id = await _setup(async_client, get_auth_headers, setup_lecturer_data, db_session)
    due = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()
    resp = await async_client.post(
        f"/api/v1/lecturer/courses/{offering_id}/tasks",
        json={"title": "CA Test 1", "due_date": due}, headers=headers,
    )
    task_id = resp.json()["task"]["id"]

    csv_bytes = b"Matric_Num,Name,CA Score\nLSU/21/0042,Test Student,17.5/20\n"
    resp = await async_client.post(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/marks/import/preview",
        files={"file": ("marks.csv", csv_bytes, "text/csv")}, headers=headers,
    )
    assert resp.status_code == 200, resp.text
    row = resp.json()["rows"][0]
    assert row["score"] == 17.5 and row["issue"] is None

    resp = await async_client.post(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/marks/import",
        json={"records": [{"student_id": str(student_id), "score": 17.5}]}, headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["imported"] == 1

    # Re-import updates instead of duplicating
    resp = await async_client.post(
        f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/marks/import",
        json={"records": [{"student_id": str(student_id), "score": 18}]}, headers=headers,
    )
    assert resp.status_code == 200

    resp = await async_client.get(f"/api/v1/lecturer/courses/{offering_id}/tasks/{task_id}/submissions", headers=headers)
    subs = resp.json()["submissions"]
    assert len(subs) == 1 and subs[0]["total_score"] == 18
    assert subs[0]["grading_status"] == "manually_adjusted"
