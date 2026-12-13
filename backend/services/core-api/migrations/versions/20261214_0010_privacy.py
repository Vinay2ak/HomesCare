"""privacy: encrypted personal data, consents, erasures, audit log and two-step login

Needs DATA_ENCRYPTION_KEY, and encrypts the rows that are already there.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-14 00:10:22.114207
"""

from collections.abc import Callable, Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from homecare_shared.crypto import decrypt, encrypt, get_crypto_settings, phone_hash

revision: str = '0008'
down_revision: str | Sequence[str] | None = '0007'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Table, its columns with their old length.
ENCRYPTED = (
    ('users', {'phone': 20, 'full_name': 120}),
    ('homes', {'nickname': 80, 'address_line': 300, 'society_name': 120, 'flat_number': 40}),
    ('job_proofs', {'external_worker_name': 120, 'external_worker_phone': 20}),
    ('quote_checks', {'technician_upi_id': 100}),
)


def _rewrite(table: str, columns: Sequence[str], change: Callable[[str, str], str]) -> None:
    connection = op.get_bind()
    rows = sa.table(table, sa.column('id'), *(sa.column(name, sa.Text) for name in columns))
    for row in connection.execute(sa.select(rows)).mappings().all():
        values = {
            name: change(row[name], f'{table}.{name}') for name in columns if row[name] is not None
        }
        if values:
            connection.execute(sa.update(rows).where(rows.c.id == row['id']).values(values))


def upgrade() -> None:
    get_crypto_settings()  # Fails here, before anything changes, when the key is missing.

    for table, columns in ENCRYPTED:
        for name, length in columns.items():
            op.alter_column(table, name, type_=sa.Text(), existing_type=sa.String(length))
    op.add_column('users', sa.Column('phone_hash', sa.String(64)))
    users = sa.table('users', sa.column('id'), sa.column('phone'), sa.column('phone_hash'))
    connection = op.get_bind()
    for user_id, phone in connection.execute(sa.select(users.c.id, users.c.phone)).all():
        connection.execute(
            sa.update(users).where(users.c.id == user_id).values(phone_hash=phone_hash(phone))
        )
    for table, columns in ENCRYPTED:
        _rewrite(table, list(columns), encrypt)
    op.drop_constraint(op.f('uq_users_phone'), 'users', type_='unique')
    op.create_unique_constraint(op.f('uq_users_phone_hash'), 'users', ['phone_hash'])
    op.alter_column('users', 'phone', nullable=True)

    op.add_column('users', sa.Column('deleted_at', sa.DateTime(timezone=True)))
    op.add_column('users', sa.Column('totp_secret', sa.Text()))
    op.add_column('users', sa.Column('totp_last_step', sa.BigInteger()))

    op.create_table('consents',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('kind', sa.Enum('NOTICE', 'HOME_MEDIA', name='kind', native_enum=False, create_constraint=True, length=32), nullable=False),
    sa.Column('user_id', sa.Uuid(), nullable=True),
    sa.Column('quote_check_id', sa.Uuid(), nullable=True),
    sa.Column('notice_version', sa.String(length=20), nullable=False),
    sa.Column('language', sa.Enum('en', 'hi', name='language', native_enum=False, create_constraint=True, length=32), nullable=False),
    sa.Column('given_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('withdrawn_at', sa.DateTime(timezone=True), nullable=True),
    sa.CheckConstraint('num_nonnulls(user_id, quote_check_id) = 1', name=op.f('ck_consents_one_giver')),
    sa.ForeignKeyConstraint(['quote_check_id'], ['quote_checks.id'], name=op.f('fk_consents_quote_check_id_quote_checks')),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_consents_user_id_users')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_consents'))
    )
    op.create_index(op.f('ix_consents_quote_check_id'), 'consents', ['quote_check_id'], unique=False)
    op.create_index('uq_consents_current', 'consents', ['user_id', 'kind', 'notice_version'], unique=True, postgresql_where=sa.text('withdrawn_at IS NULL'))

    op.create_table('erasures',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('user_id', sa.Uuid(), nullable=True),
    sa.Column('job_ids', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('quote_check_ids', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('asked_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('done_at', sa.DateTime(timezone=True), nullable=True),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_erasures'))
    )

    op.create_table('audit_log',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('action', sa.Enum('DATA_EXPORTED', 'ACCOUNT_DELETED', 'HOME_MEDIA_WITHDRAWN', 'STAFF_LOGGED_IN', 'TWO_STEP_SET_UP', 'TWO_STEP_RESET', name='action', native_enum=False, create_constraint=True, length=32), nullable=False),
    sa.Column('user_id', sa.Uuid(), nullable=False),
    sa.Column('occurred_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_audit_log_user_id_users')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_audit_log'))
    )
    op.create_index(op.f('ix_audit_log_user_id'), 'audit_log', ['user_id'], unique=False)


def downgrade() -> None:
    op.drop_table('audit_log')
    op.drop_table('erasures')
    op.drop_table('consents')
    op.drop_column('users', 'totp_last_step')
    op.drop_column('users', 'totp_secret')
    op.drop_column('users', 'deleted_at')
    for table, columns in ENCRYPTED:
        _rewrite(table, list(columns), decrypt)
    # Deleted accounts have no number, but every row needs one again.
    op.execute("UPDATE users SET phone = 'x' || left(replace(id::text, '-', ''), 19) WHERE phone IS NULL")
    op.alter_column('users', 'phone', nullable=False)
    op.drop_constraint(op.f('uq_users_phone_hash'), 'users', type_='unique')
    op.create_unique_constraint(op.f('uq_users_phone'), 'users', ['phone'])
    op.drop_column('users', 'phone_hash')
    for table, columns in ENCRYPTED:
        for name, length in columns.items():
            op.alter_column(table, name, type_=sa.String(length), existing_type=sa.Text())
