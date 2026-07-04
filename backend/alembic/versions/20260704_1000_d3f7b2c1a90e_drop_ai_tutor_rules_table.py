"""drop_ai_tutor_rules_table

Revision ID: d3f7b2c1a90e
Revises: 20260607_1600_strip_material_file_urls
Create Date: 2026-07-04 10:00:00.000000

Standalone migration to drop the legacy ai_tutor_rules table.

This table was created as part of the initial schema for the legacy
AI tutor implementation, which has now been decommissioned. The new
AI tutor system (Epic A onwards) uses a different schema under the
tutor_* table prefix and does not use this table.

DO NOT combine this migration with any Epic A new-schema migration —
keep them independent so either can be reverted without touching the other.

Rollback: downgrade() recreates the table structure. Row data is not
preserved by downgrade() — take a pg_dump of ai_tutor_rules before
applying upgrade() if the data is needed.
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "d3f7b2c1a90e"
down_revision: Union[str, None] = "b3e1f9a72c05"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_table("ai_tutor_rules")


def downgrade() -> None:
    # Recreates the exact schema that was created in the initial migration.
    # Row data will NOT be restored — this only reconstructs the table structure.
    op.create_table(
        "ai_tutor_rules",
        sa.Column("id", postgresql.UUID(), nullable=False),
        sa.Column("offering_id", postgresql.UUID(), nullable=False),
        sa.Column("rules", sa.Text(), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["offering_id"],
            ["course_offerings.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("offering_id"),
    )
