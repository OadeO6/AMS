# src/app/services/paper_import.py
"""
Paper-to-digital import pipeline.

Turns a physical sheet into structured rows matched against a course roster:

* Attendance sign-in registers  -> {matric_num, present/absent}
* Continuous-assessment mark sheets -> {matric_num, score}

Accepted inputs:
* Structured files: .csv, .xlsx, .xls
* Scans / photos:   .pdf, .jpg, .jpeg, .png, .webp — read with Gemini vision
  (handwriting recognition) into structured JSON.

The pipeline is two-step: ``preview_*`` parses + matches without writing
anything, so the lecturer can verify every row before committing via the
normal attendance endpoint or ``commit_marks``.
"""

from __future__ import annotations

import csv
import io
import os
import re
import tempfile
import uuid
from datetime import datetime, UTC
from typing import Literal

import structlog
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import ValidationError
from app.models.task import Submission
from app.models.user import User
from app.repositories.task import QuestionRepository, SubmissionRepository
from app.services.gemini_wrapper import GeminiClientWrapper
from app.services.lecturer import LecturerService

logger = structlog.get_logger(__name__)

TABULAR_EXTENSIONS = {".csv", ".xlsx", ".xls"}
SCAN_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png", ".webp"}
SUPPORTED_IMPORT_EXTENSIONS = TABULAR_EXTENSIONS | SCAN_EXTENSIONS
MAX_IMPORT_BYTES = 15 * 1024 * 1024

ImportKind = Literal["attendance", "marks"]

PRESENT_WORDS = {"present", "p", "yes", "y", "1", "true", "x", "✓", "signed", "attended"}
ABSENT_WORDS = {"absent", "a", "no", "n", "0", "false", "", "-"}


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class _ExtractedRow(BaseModel):
    """One row read off a scanned sheet by Gemini."""

    matric_num: str = Field(description="Matriculation / registration number exactly as written.")
    name: str | None = Field(default=None, description="Student name if written on the row.")
    value: str | None = Field(
        default=None,
        description=(
            "For attendance: 'present' if the row has a signature, initials or tick, "
            "otherwise 'absent'. For mark sheets: the numeric score written on the row."
        ),
    )
    confidence: float | None = Field(
        default=None, description="0-1 confidence that the matric number was read correctly."
    )


class ImportPreviewRow(BaseModel):
    line: int
    raw_matric: str
    raw_name: str | None = None
    raw_value: str | None = None
    student_id: uuid.UUID | None = None
    student_name: str | None = None
    matric_num: str | None = None
    # attendance: "present"/"absent"; marks: numeric score
    status: Literal["present", "absent"] | None = None
    score: float | None = None
    confidence: float | None = None
    issue: str | None = None  # None means the row is ready to import


class RosterStudent(BaseModel):
    student_id: uuid.UUID
    name: str
    matric_num: str | None


class ImportPreviewResponse(BaseModel):
    kind: ImportKind
    source: Literal["tabular", "scan"]
    rows: list[ImportPreviewRow]
    missing_students: list[RosterStudent]
    matched: int
    issues: int
    max_score: float | None = None


class MarkImportRecord(BaseModel):
    student_id: uuid.UUID
    score: float = Field(ge=0)


class MarkImportRequest(BaseModel):
    records: list[MarkImportRecord] = Field(min_length=1)


class MarkImportResponse(BaseModel):
    message: str
    imported: int


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def normalize_matric(value: str | None) -> str:
    """Upper-case and drop whitespace so 'lsu / 21 / 0042' == 'LSU/21/0042'."""
    return re.sub(r"\s+", "", (value or "")).upper()


def _pick_column(headers: list[str], *candidates: str) -> int | None:
    lowered = [h.strip().lower() for h in headers]
    for cand in candidates:
        for i, h in enumerate(lowered):
            if cand in h:
                return i
    return None


def _read_tabular(data: bytes, ext: str) -> list[list[str]]:
    if ext == ".csv":
        text = data.decode("utf-8-sig", errors="replace")
        return [row for row in csv.reader(io.StringIO(text)) if any(c.strip() for c in row)]
    try:
        import openpyxl
    except ImportError as e:  # pragma: no cover
        raise ValidationError("Excel import is unavailable on this server; upload a CSV instead.") from e
    wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    ws = wb.active
    rows = []
    for row in ws.iter_rows(values_only=True):
        cells = ["" if c is None else str(c).strip() for c in row]
        if any(cells):
            rows.append(cells)
    return rows


def _rows_from_table(table: list[list[str]], kind: ImportKind) -> list[_ExtractedRow]:
    if not table:
        raise ValidationError("The sheet is empty.")
    headers = table[0]
    matric_col = _pick_column(headers, "matric", "reg", "student id", "id")
    if matric_col is None:
        raise ValidationError(
            "Could not find a matric number column. Add a header row with a 'matric_num' column."
        )
    name_col = _pick_column(headers, "name")
    if kind == "attendance":
        value_col = _pick_column(headers, "status", "present", "attendance", "sign")
    else:
        value_col = _pick_column(headers, "score", "mark", "total", "ca")
        if value_col is None:
            raise ValidationError("Could not find a score column. Add a 'score' column header.")

    out = []
    for cells in table[1:]:
        def cell(i: int | None) -> str | None:
            return cells[i].strip() if i is not None and i < len(cells) else None

        matric = cell(matric_col)
        if not matric:
            continue
        value = cell(value_col)
        # Attendance sheets with no status column: listed == present.
        if kind == "attendance" and value_col is None:
            value = "present"
        out.append(_ExtractedRow(matric_num=matric, name=cell(name_col), value=value))
    return out


async def _rows_from_scan(
    db: AsyncSession, wrapper: GeminiClientWrapper, data: bytes, ext: str, kind: ImportKind
) -> list[_ExtractedRow]:
    if kind == "attendance":
        instruction = (
            "This is a scanned or photographed paper attendance sign-in register for a university class. "
            "Read every student row, including handwritten ones. For each row return the matriculation "
            "number exactly as written, the name if present, and value='present' when the row carries a "
            "signature, initials or tick in the signature/attendance column, otherwise value='absent'. "
            "Skip header rows and blank rows. Do not invent rows you cannot see."
        )
    else:
        instruction = (
            "This is a scanned or photographed paper continuous-assessment mark sheet for a university course. "
            "Read every student row, including handwritten ones. For each row return the matriculation number "
            "exactly as written, the name if present, and value set to the final score/total written for that "
            "student as a plain number (no '/max'). If the score is illegible or blank, set value to null. "
            "Skip header rows and blank rows. Do not invent rows you cannot see."
        )

    fd, temp_path = tempfile.mkstemp(suffix=ext)
    gemini_file = None
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        gemini_file = await wrapper.client.aio.files.upload(file=temp_path)
        return await wrapper.generate_content_json(
            db,
            [gemini_file, instruction],
            list[_ExtractedRow],
            system_instruction="You transcribe paper academic records into structured data accurately.",
            call_type=f"paper_import_{kind}",
        )
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)
        if gemini_file is not None:
            try:
                await wrapper.client.aio.files.delete(name=gemini_file.name)
            except Exception as e:  # best effort
                logger.warning("Failed to delete Gemini file", error=str(e))


def _parse_status(value: str | None) -> Literal["present", "absent"] | None:
    v = (value or "").strip().lower()
    if v in PRESENT_WORDS:
        return "present"
    if v in ABSENT_WORDS:
        return "absent"
    return None


def _parse_score(value: str | None) -> float | None:
    if value is None:
        return None
    m = re.search(r"-?\d+(?:\.\d+)?", str(value))
    return float(m.group()) if m else None


# ---------------------------------------------------------------------------
# Service
# ---------------------------------------------------------------------------


class PaperImportService:
    def __init__(self, db: AsyncSession, wrapper: GeminiClientWrapper | None) -> None:
        self._db = db
        self._wrapper = wrapper
        self._lecturer_svc = LecturerService(db)

    async def _extract(
        self, data: bytes, filename: str, kind: ImportKind
    ) -> tuple[list[_ExtractedRow], Literal["tabular", "scan"]]:
        ext = os.path.splitext(filename or "")[1].lower()
        if ext not in SUPPORTED_IMPORT_EXTENSIONS:
            raise ValidationError(
                f"Unsupported file type '{ext}'. Use one of: {', '.join(sorted(SUPPORTED_IMPORT_EXTENSIONS))}"
            )
        if len(data) > MAX_IMPORT_BYTES:
            raise ValidationError("File is too large (max 15 MB).")
        if ext in TABULAR_EXTENSIONS:
            return _rows_from_table(_read_tabular(data, ext), kind), "tabular"
        if self._wrapper is None:
            from app.exceptions import ServiceUnavailableError

            raise ServiceUnavailableError(detail="Reading scanned sheets requires GEMINI_API_KEY")
        return await _rows_from_scan(self._db, self._wrapper, data, ext, kind), "scan"

    async def _roster(self, lecturer: User, offering_id: uuid.UUID) -> list[RosterStudent]:
        regs = await self._lecturer_svc.list_students(lecturer, offering_id, status="approved")
        return [
            RosterStudent(
                student_id=r.student.id,
                name=f"{r.student.first_name or ''} {r.student.last_name or ''}".strip() or "Unknown",
                matric_num=r.student.matric_num,
            )
            for r in regs
        ]

    async def _build_preview(
        self,
        lecturer: User,
        offering_id: uuid.UUID,
        data: bytes,
        filename: str,
        kind: ImportKind,
        max_score: float | None = None,
    ) -> ImportPreviewResponse:
        extracted, source = await self._extract(data, filename, kind)
        roster = await self._roster(lecturer, offering_id)
        by_matric = {normalize_matric(s.matric_num): s for s in roster if s.matric_num}

        rows: list[ImportPreviewRow] = []
        seen: set[uuid.UUID] = set()
        for i, ex in enumerate(extracted, start=1):
            row = ImportPreviewRow(
                line=i,
                raw_matric=ex.matric_num,
                raw_name=ex.name,
                raw_value=ex.value,
                confidence=ex.confidence,
            )
            student = by_matric.get(normalize_matric(ex.matric_num))
            if student is None:
                row.issue = "Matric number not enrolled (approved) in this course"
            else:
                row.student_id = student.student_id
                row.student_name = student.name
                row.matric_num = student.matric_num
                if student.student_id in seen:
                    row.issue = "Duplicate row for this student"
                seen.add(student.student_id)

            if kind == "attendance":
                row.status = _parse_status(ex.value)
                if row.status is None and row.issue is None:
                    row.issue = f"Unrecognised attendance value '{ex.value}'"
            else:
                row.score = _parse_score(ex.value)
                if row.issue is None:
                    if row.score is None:
                        row.issue = "Missing or illegible score"
                    elif row.score < 0:
                        row.issue = "Score cannot be negative"
                    elif max_score and row.score > max_score:
                        row.issue = f"Score exceeds task maximum ({max_score:g})"
            rows.append(row)

        missing = [s for s in roster if s.student_id not in seen]
        issues = sum(1 for r in rows if r.issue)
        return ImportPreviewResponse(
            kind=kind,
            source=source,
            rows=rows,
            missing_students=missing,
            matched=len(rows) - issues,
            issues=issues,
            max_score=max_score,
        )

    # -- Attendance ---------------------------------------------------------

    async def preview_attendance(
        self, lecturer: User, offering_id: uuid.UUID, session_id: uuid.UUID, data: bytes, filename: str
    ) -> ImportPreviewResponse:
        sess = await self._lecturer_svc.get_owned_session(lecturer, session_id)
        if sess.offering_id != offering_id:
            raise ValidationError("Session does not belong to this course")
        return await self._build_preview(lecturer, offering_id, data, filename, "attendance")

    # -- Mark sheets ----------------------------------------------------------

    async def _task_max_score(self, task_id: uuid.UUID) -> float | None:
        questions = await QuestionRepository(self._db).list_by_task(task_id)
        total = sum(q.score for q in questions if q.parent_question_id is not None)
        return float(total) if total else None

    async def preview_marks(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, data: bytes, filename: str
    ) -> ImportPreviewResponse:
        await self._lecturer_svc.get_task(lecturer, offering_id, task_id)
        max_score = await self._task_max_score(task_id)
        return await self._build_preview(lecturer, offering_id, data, filename, "marks", max_score)

    async def commit_marks(
        self, lecturer: User, offering_id: uuid.UUID, task_id: uuid.UUID, payload: MarkImportRequest
    ) -> int:
        """Write confirmed paper marks as lecturer-finalised task scores."""
        await self._lecturer_svc.get_task(lecturer, offering_id, task_id)
        max_score = await self._task_max_score(task_id)
        enrolled = {s.student_id for s in await self._roster(lecturer, offering_id)}

        for rec in payload.records:
            if rec.student_id not in enrolled:
                raise ValidationError(f"Student {rec.student_id} is not enrolled in this course")
            if max_score and rec.score > max_score:
                raise ValidationError(f"Score {rec.score:g} exceeds task maximum ({max_score:g})")

        repo = SubmissionRepository(self._db)
        now = datetime.now(UTC)
        for rec in payload.records:
            sub: Submission | None = await repo.get_by_student_and_task(rec.student_id, task_id)
            if sub is None:
                await repo.create(
                    task_id=task_id,
                    student_id=rec.student_id,
                    file_url=None,
                    submitted_at=now,
                    is_late=False,
                    grading_status="manually_adjusted",
                    total_score=rec.score,
                    graded_at=now,
                )
            else:
                await repo.update(
                    sub, total_score=rec.score, grading_status="manually_adjusted", graded_at=now
                )
        logger.info(
            "Paper mark sheet imported",
            task_id=str(task_id),
            lecturer_id=str(lecturer.id),
            count=len(payload.records),
        )
        return len(payload.records)
