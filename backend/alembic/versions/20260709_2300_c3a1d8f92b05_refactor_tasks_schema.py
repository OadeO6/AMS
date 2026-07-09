"""Refactor tasks schema — lifecycle, versioned marking guides, dual-score grading.

Revision ID: c3a1d8f92b05
Revises: 20260704_1127_d2d77b6c3782_add_tutor_tables
Create Date: 2026-07-09 23:00:00

Changes
-------
1.  tasks
    - DROP   marking_guide_url
    - ALTER  due_date → NULLABLE
    - ADD    status VARCHAR(20) DEFAULT 'draft'
    - ADD    published_at TIMESTAMPTZ
    - ADD    allow_late_submission BOOLEAN DEFAULT false
    - ADD    ai_grading kept (no structural change)
    - ADD    active_marking_guide_id UUID FK → marking_guides.id  (added after table creation)

2.  CREATE TABLE marking_guides
    - id, task_id FK, file_url, parsed_json JSONB, status, created_at, updated_at

3.  questions
    - DROP   type
    - DROP   options
    - ADD    parent_question_id UUID FK → questions.id (self-referential, nullable)

4.  submissions
    - ADD    file_url VARCHAR(1000)
    - ADD    is_late BOOLEAN DEFAULT false
    - ADD    marking_guide_id UUID FK → marking_guides.id
    - DATA MIGRATION: rename grading_status values
        ai_draft        → ai_graded
        ai_approved     → approved
        manually_graded → manually_adjusted
    - ALTER  server_default to 'ungraded' (was already 'ungraded', no-op)

5.  CREATE TABLE sub_question_grades
    - id, submission_id FK, question_id FK, marking_guide_id FK,
      ai_score FLOAT, real_score FLOAT, feedback TEXT,
      created_at, updated_at

6.  DROP TABLE answers
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = "c3a1d8f92b05"
down_revision = "20260704_1127_d2d77b6c3782"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ------------------------------------------------------------------
    # 1a. Drop the old flat marking_guide_url from tasks
    # ------------------------------------------------------------------
    op.drop_column("tasks", "marking_guide_url")

    # ------------------------------------------------------------------
    # 1b. Make due_date nullable (was NOT NULL)
    # ------------------------------------------------------------------
    op.alter_column("tasks", "due_date", existing_type=sa.DateTime(timezone=True), nullable=True)

    # ------------------------------------------------------------------
    # 1c. Add lifecycle columns to tasks
    # ------------------------------------------------------------------
    op.add_column(
        "tasks",
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default="draft",
        ),
    )
    op.add_column(
        "tasks",
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "tasks",
        sa.Column(
            "allow_late_submission",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
    )

    # ------------------------------------------------------------------
    # 2. Create marking_guides BEFORE adding the FK on tasks
    # ------------------------------------------------------------------
    op.create_table(
        "marking_guides",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            default=None,  # handled by Python-side uuid4
        ),
        sa.Column(
            "task_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tasks.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("file_url", sa.String(1000), nullable=True),
        sa.Column("parsed_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default="pending_preview",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("ix_marking_guides_task_id", "marking_guides", ["task_id"])

    # ------------------------------------------------------------------
    # 1d. Add active_marking_guide_id FK to tasks (use_alter breaks cycle)
    # ------------------------------------------------------------------
    op.add_column(
        "tasks",
        sa.Column(
            "active_marking_guide_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
    )
    op.create_foreign_key(
        "fk_tasks_active_guide",
        "tasks",
        "marking_guides",
        ["active_marking_guide_id"],
        ["id"],
        ondelete="SET NULL",
        # use_alter is implicit when the FK is created separately from the table
    )

    # ------------------------------------------------------------------
    # 3. Refactor questions: drop type/options, add parent_question_id
    # ------------------------------------------------------------------
    op.drop_column("questions", "type")
    op.drop_column("questions", "options")

    op.add_column(
        "questions",
        sa.Column(
            "parent_question_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("questions.id", ondelete="CASCADE"),
            nullable=True,
        ),
    )
    op.create_index("ix_questions_parent_question_id", "questions", ["parent_question_id"])

    # ------------------------------------------------------------------
    # 4. Extend submissions: is_late, file_url, marking_guide_id
    # ------------------------------------------------------------------
    op.add_column(
        "submissions",
        sa.Column("file_url", sa.String(1000), nullable=True),
    )
    op.add_column(
        "submissions",
        sa.Column(
            "is_late",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
    )
    op.add_column(
        "submissions",
        sa.Column(
            "marking_guide_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("marking_guides.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )

    # Data migration: rename grading_status values to match new enum.
    # Existing data (dev/test only — see Q3 response) is migrated here.
    # Order matters: rename 'manually_graded' first to avoid clashing with interim names.
    op.execute(
        """
        UPDATE submissions
        SET grading_status = CASE grading_status
            WHEN 'ai_draft'        THEN 'ai_graded'
            WHEN 'ai_approved'     THEN 'approved'
            WHEN 'manually_graded' THEN 'manually_adjusted'
            ELSE grading_status   -- 'ungraded' stays as-is
        END
        """
    )

    # ------------------------------------------------------------------
    # 5. Create sub_question_grades
    # ------------------------------------------------------------------
    op.create_table(
        "sub_question_grades",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            default=None,
        ),
        sa.Column(
            "submission_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("submissions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "question_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("questions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "marking_guide_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("marking_guides.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("ai_score", sa.Float(), nullable=True),
        sa.Column("real_score", sa.Float(), nullable=True),
        sa.Column("feedback", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("ix_sqg_submission_id", "sub_question_grades", ["submission_id"])
    op.create_index("ix_sqg_question_id", "sub_question_grades", ["question_id"])

    # ------------------------------------------------------------------
    # 6. Drop the legacy answers table
    # ------------------------------------------------------------------
    op.drop_table("answers")


def downgrade() -> None:
    # ------------------------------------------------------------------
    # Reverse order of upgrade
    # ------------------------------------------------------------------

    # 6 (reverse): Recreate answers table
    op.create_table(
        "answers",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "submission_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("submissions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "question_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("questions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("selected_option", sa.String(500), nullable=True),
        sa.Column("text_answer", sa.Text(), nullable=True),
        sa.Column("file_url", sa.String(1000), nullable=True),
        sa.Column("score", sa.Float(), nullable=True),
        sa.Column("feedback", sa.Text(), nullable=True),
    )
    op.create_index("ix_answers_submission_id", "answers", ["submission_id"])

    # 5 (reverse): Drop sub_question_grades
    op.drop_index("ix_sqg_question_id", table_name="sub_question_grades")
    op.drop_index("ix_sqg_submission_id", table_name="sub_question_grades")
    op.drop_table("sub_question_grades")

    # 4 (reverse): Remove columns from submissions + reverse data migration
    op.execute(
        """
        UPDATE submissions
        SET grading_status = CASE grading_status
            WHEN 'ai_graded'          THEN 'ai_draft'
            WHEN 'approved'           THEN 'ai_approved'
            WHEN 'manually_adjusted'  THEN 'manually_graded'
            ELSE grading_status
        END
        """
    )
    op.drop_column("submissions", "marking_guide_id")
    op.drop_column("submissions", "is_late")
    op.drop_column("submissions", "file_url")

    # 3 (reverse): Restore questions columns
    op.drop_index("ix_questions_parent_question_id", table_name="questions")
    op.drop_column("questions", "parent_question_id")
    op.add_column(
        "questions",
        sa.Column("type", sa.String(30), nullable=False, server_default="document_upload"),
    )
    op.add_column(
        "questions",
        sa.Column(
            "options",
            postgresql.ARRAY(sa.String()),
            nullable=True,
        ),
    )

    # 1d (reverse): Drop tasks FK + column before dropping marking_guides
    op.drop_constraint("fk_tasks_active_guide", "tasks", type_="foreignkey")
    op.drop_column("tasks", "active_marking_guide_id")

    # 2 (reverse): Drop marking_guides
    op.drop_index("ix_marking_guides_task_id", table_name="marking_guides")
    op.drop_table("marking_guides")

    # 1c (reverse): Drop lifecycle columns from tasks
    op.drop_column("tasks", "allow_late_submission")
    op.drop_column("tasks", "published_at")
    op.drop_column("tasks", "status")

    # 1b (reverse): Restore due_date as NOT NULL
    # NOTE: This will fail if any row has due_date = NULL. On downgrade, set a sentinel.
    op.execute("UPDATE tasks SET due_date = now() WHERE due_date IS NULL")
    op.alter_column("tasks", "due_date", existing_type=sa.DateTime(timezone=True), nullable=False)

    # 1a (reverse): Restore marking_guide_url on tasks
    op.add_column(
        "tasks",
        sa.Column("marking_guide_url", sa.String(1000), nullable=True),
    )
