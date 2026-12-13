"""payments, plans and outcomes

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-13 20:10:04.512630
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0007'
down_revision: str | Sequence[str] | None = '0006'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD_STATUSES = (
    'LINK_SENT', 'UPLOADED', 'IN_REVIEW', 'VERDICT_READY', 'APPROVED', 'REVISION_REQUESTED', 'REJECTED',
)
OLD_EVENTS = (
    'CREATED', 'LINK_RENEWED', 'LINK_OPENED', 'QUOTE_SENT', 'REVIEW_STARTED', 'VERDICT_GIVEN',
    'APPROVED', 'REVISION_REQUESTED', 'REJECTED',
)
NEW = ('PAID', 'OUTCOME_RECORDED', 'CLOSED')


def _allow(table: str, column: str, values: tuple[str, ...]) -> None:
    name = op.f(f'ck_{table}_{column}')
    op.drop_constraint(name, table, type_='check')
    op.create_check_constraint(name, table, sa.column(column, sa.String).in_(values))


def _kind(name: str, *values: str) -> sa.Enum:
    return sa.Enum(*values, name=name, native_enum=False, create_constraint=True, length=32)


def upgrade() -> None:
    op.create_table('home_plans',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('home_id', sa.Uuid(), nullable=False),
    sa.Column('checks_total', sa.Integer(), nullable=False),
    sa.Column('starts_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('ends_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint('checks_total > 0', name=op.f('ck_home_plans_checks_positive')),
    sa.CheckConstraint('ends_at > starts_at', name=op.f('ck_home_plans_ends_later')),
    sa.ForeignKeyConstraint(['home_id'], ['homes.id'], name=op.f('fk_home_plans_home_id_homes')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_home_plans'))
    )
    op.create_index(op.f('ix_home_plans_home_id'), 'home_plans', ['home_id'], unique=False)

    _allow('quote_checks', 'status', OLD_STATUSES + NEW)
    _allow('quote_events', 'event_type', OLD_EVENTS + NEW)
    op.add_column('quote_checks', sa.Column('technician_upi_id', sa.String(length=100), nullable=True))
    op.add_column('quote_checks', sa.Column('paid_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('quote_checks', sa.Column('plan_id', sa.Uuid(), nullable=True))
    op.create_index(op.f('ix_quote_checks_paid_at'), 'quote_checks', ['paid_at'], unique=False)
    op.create_index(op.f('ix_quote_checks_plan_id'), 'quote_checks', ['plan_id'], unique=False)
    op.create_foreign_key(op.f('fk_quote_checks_plan_id_home_plans'), 'quote_checks', 'home_plans', ['plan_id'], ['id'])

    op.create_table('payments',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('kind', _kind('kind', 'CHECK', 'PLAN'), nullable=False),
    sa.Column('user_id', sa.Uuid(), nullable=False),
    sa.Column('home_id', sa.Uuid(), nullable=False),
    sa.Column('quote_check_id', sa.Uuid(), nullable=True),
    sa.Column('amount_paise', sa.Integer(), nullable=False),
    sa.Column('status', _kind('status', 'PENDING', 'PAID', 'CLOSED'), nullable=False),
    sa.Column('provider', _kind('provider', 'SIMULATED', 'RAZORPAY_TEST', 'RAZORPAY_LIVE'), nullable=False),
    sa.Column('link_id', sa.String(length=64), nullable=False),
    sa.Column('link_url', sa.String(length=300), nullable=False),
    sa.Column('provider_payment_id', sa.String(length=64), nullable=True),
    sa.Column('plan_id', sa.Uuid(), nullable=True),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('paid_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint('amount_paise > 0', name=op.f('ck_payments_amount_positive')),
    sa.CheckConstraint("(status = 'PAID') = (paid_at IS NOT NULL)", name=op.f('ck_payments_paid_at_when_paid')),
    sa.CheckConstraint("kind = 'PLAN' OR quote_check_id IS NOT NULL", name=op.f('ck_payments_check_has_quote')),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_payments_user_id_users')),
    sa.ForeignKeyConstraint(['home_id'], ['homes.id'], name=op.f('fk_payments_home_id_homes')),
    sa.ForeignKeyConstraint(['quote_check_id'], ['quote_checks.id'], name=op.f('fk_payments_quote_check_id_quote_checks')),
    sa.ForeignKeyConstraint(['plan_id'], ['home_plans.id'], name=op.f('fk_payments_plan_id_home_plans')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_payments')),
    sa.UniqueConstraint('link_id', name=op.f('uq_payments_link_id')),
    sa.UniqueConstraint('provider_payment_id', name=op.f('uq_payments_provider_payment_id')),
    sa.UniqueConstraint('plan_id', name=op.f('uq_payments_plan_id'))
    )
    op.create_index(op.f('ix_payments_home_id'), 'payments', ['home_id'], unique=False)
    op.create_index(op.f('ix_payments_quote_check_id'), 'payments', ['quote_check_id'], unique=False)
    op.create_index('uq_payments_open_quote', 'payments', ['quote_check_id'], unique=True, postgresql_where=sa.text("status = 'PENDING'"))
    op.create_index('uq_payments_open_plan', 'payments', ['home_id'], unique=True, postgresql_where=sa.text("status = 'PENDING' AND kind = 'PLAN'"))

    op.create_table('quote_outcomes',
    sa.Column('quote_check_id', sa.Uuid(), nullable=False),
    sa.Column('original_amount_paise', sa.Integer(), nullable=False),
    sa.Column('final_amount_paise', sa.Integer(), nullable=False),
    sa.Column('is_fixed', sa.Boolean(), nullable=False),
    sa.Column('recorded_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint('original_amount_paise > 0', name=op.f('ck_quote_outcomes_original_positive')),
    sa.CheckConstraint('final_amount_paise >= 0', name=op.f('ck_quote_outcomes_final_not_negative')),
    sa.ForeignKeyConstraint(['quote_check_id'], ['quote_checks.id'], name=op.f('fk_quote_outcomes_quote_check_id_quote_checks')),
    sa.PrimaryKeyConstraint('quote_check_id', name=op.f('pk_quote_outcomes'))
    )
    op.create_index(op.f('ix_quote_outcomes_recorded_at'), 'quote_outcomes', ['recorded_at'], unique=False)

    op.create_table('webhook_events',
    sa.Column('id', sa.String(length=64), nullable=False),
    sa.Column('event_type', sa.String(length=64), nullable=False),
    sa.Column('received_at', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_webhook_events'))
    )


def downgrade() -> None:
    """Payments, plans and outcomes are lost. Paid checks go back to being approved."""
    op.drop_table('webhook_events')
    op.drop_table('quote_outcomes')
    op.drop_table('payments')
    op.execute("DELETE FROM quote_events WHERE event_type IN ('PAID', 'OUTCOME_RECORDED', 'CLOSED')")
    op.execute("UPDATE quote_checks SET status = 'APPROVED' WHERE status IN ('PAID', 'OUTCOME_RECORDED', 'CLOSED')")
    _allow('quote_events', 'event_type', OLD_EVENTS)
    _allow('quote_checks', 'status', OLD_STATUSES)
    for column in ('plan_id', 'paid_at', 'technician_upi_id'):
        op.drop_column('quote_checks', column)
    op.drop_table('home_plans')
