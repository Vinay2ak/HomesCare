"""notifications read

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-13 13:25:02.518330
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0005'
down_revision: str | Sequence[str] | None = '0004'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('notification_logs', sa.Column('read_at', sa.DateTime(timezone=True), nullable=True))
    # Messages from before the app showed them are not news.
    op.execute('UPDATE notification_logs SET read_at = created_at')


def downgrade() -> None:
    op.drop_column('notification_logs', 'read_at')
