"""price book

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-13 17:15:20.114207
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0006'
down_revision: str | Sequence[str] | None = '0005'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ITEMS = (
    'visit_fee', 'service_dry', 'service_wet', 'gas_refill_R32', 'gas_refill_R22',
    'leak_fix_brazing', 'capacitor', 'fan_motor', 'PCB_repair', 'compressor', 'other',
)
VERDICTS = ('FAIR', 'OVERPRICED', 'LEAK_TEST_FIRST', 'GAUGE_PHOTO_FIRST', 'UNCLEAR')


def _kind(name: str, *values: str) -> sa.Enum:
    return sa.Enum(*values, name=name, native_enum=False, create_constraint=True, length=32)


def upgrade() -> None:
    op.add_column('quote_lines', sa.Column('suggested', _kind('suggested', *VERDICTS), nullable=True))
    op.create_table('price_points',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('item', _kind('item', *ITEMS), nullable=False),
    sa.Column('quoted_amount_paise', sa.Integer(), nullable=False),
    sa.Column('final_amount_paise', sa.Integer(), nullable=True),
    sa.Column('city', sa.String(length=80), nullable=False),
    sa.Column('state', sa.String(length=40), nullable=True),
    sa.Column('area', sa.String(length=80), nullable=True),
    sa.Column('brand', sa.String(length=80), nullable=True),
    sa.Column('ac_type', _kind('ac_type', 'SPLIT', 'WINDOW'), nullable=True),
    sa.Column('tonnage', sa.Numeric(precision=2, scale=1, asdecimal=False), nullable=True),
    sa.Column('is_inverter', sa.Boolean(), nullable=True),
    sa.Column('ac_age_years', sa.Integer(), nullable=True),
    sa.Column('fault_category', sa.String(length=80), nullable=True),
    sa.Column('quoted_on', sa.Date(), nullable=False),
    sa.Column('source', _kind('source', 'SEED', 'MANUAL', 'CHECK'), nullable=False),
    sa.Column('status', _kind('status', 'WAITING', 'IN_USE', 'LEFT_OUT'), nullable=False),
    sa.Column('fingerprint', sa.String(length=64), nullable=False),
    sa.Column('quote_check_id', sa.Uuid(), nullable=True),
    sa.Column('verdict', _kind('verdict', *VERDICTS), nullable=True),
    sa.Column('decided_by_id', sa.Uuid(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint('quoted_amount_paise > 0', name=op.f('ck_price_points_quoted_positive')),
    sa.CheckConstraint('final_amount_paise > 0', name=op.f('ck_price_points_final_positive')),
    sa.CheckConstraint("item <> 'other'", name=op.f('ck_price_points_comparable')),
    sa.ForeignKeyConstraint(['quote_check_id'], ['quote_checks.id'], name=op.f('fk_price_points_quote_check_id_quote_checks')),
    sa.ForeignKeyConstraint(['decided_by_id'], ['users.id'], name=op.f('fk_price_points_decided_by_id_users')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_price_points')),
    sa.UniqueConstraint('fingerprint', name=op.f('uq_price_points_fingerprint'))
    )
    op.create_index(op.f('ix_price_points_quote_check_id'), 'price_points', ['quote_check_id'], unique=False)
    op.create_index('ix_price_points_status_item_city', 'price_points', ['status', 'item', 'city'], unique=False)


def downgrade() -> None:
    """The price book is lost. Export it first if it is needed."""
    op.drop_table('price_points')
    op.drop_column('quote_lines', 'suggested')
