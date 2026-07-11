"""add_timestamps_to_submissions

Revision ID: 5034ac795328
Revises: c3a1d8f92b05
Create Date: 2026-07-11 14:10:00.000000

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = '5034ac795328'
down_revision: Union[str, None] = 'c3a1d8f92b05'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Adding created_at and updated_at to submissions table
    op.add_column('submissions', sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False))
    op.add_column('submissions', sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False))


def downgrade() -> None:
    # Dropping created_at and updated_at from submissions table
    op.drop_column('submissions', 'updated_at')
    op.drop_column('submissions', 'created_at')
