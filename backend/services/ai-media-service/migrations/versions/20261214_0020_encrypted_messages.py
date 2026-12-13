"""encrypted messages

Needs DATA_ENCRYPTION_KEY, and encrypts the rows that are already there.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-14 00:20:41.330915
"""

from collections.abc import Callable, Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from homecare_shared.crypto import decrypt, encrypt, get_crypto_settings

revision: str = '0006'
down_revision: str | Sequence[str] | None = '0005'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

COLUMNS = ('recipient_phone', 'payload_json')
LOGS = sa.table('notification_logs', sa.column('id'), *(sa.column(name, sa.Text) for name in COLUMNS))


def _rewrite(change: Callable[[str, str], str]) -> None:
    connection = op.get_bind()
    for row in connection.execute(sa.select(LOGS)).mappings().all():
        values = {name: change(row[name], f'notification_logs.{name}') for name in COLUMNS}
        connection.execute(sa.update(LOGS).where(LOGS.c.id == row['id']).values(values))


def upgrade() -> None:
    get_crypto_settings()  # Fails here, before anything changes, when the key is missing.
    op.alter_column('notification_logs', 'recipient_phone', type_=sa.Text(), existing_type=sa.String(20))
    op.alter_column('notification_logs', 'payload_json', type_=sa.Text(), existing_type=postgresql.JSONB(), postgresql_using='payload_json::text')
    _rewrite(encrypt)


def downgrade() -> None:
    _rewrite(decrypt)
    op.alter_column('notification_logs', 'payload_json', type_=postgresql.JSONB(), existing_type=sa.Text(), postgresql_using='payload_json::jsonb')
    op.alter_column('notification_logs', 'recipient_phone', type_=sa.String(20), existing_type=sa.Text())
