"""quote verdicts

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-13 12:40:11.307415
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0005'
down_revision: str | Sequence[str] | None = '0004'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD_STATUSES = ('LINK_SENT', 'UPLOADED')
NEW_STATUSES = ('IN_REVIEW', 'VERDICT_READY', 'APPROVED', 'REVISION_REQUESTED', 'REJECTED')
OLD_EVENTS = ('CREATED', 'LINK_RENEWED', 'LINK_OPENED', 'QUOTE_SENT')
NEW_EVENTS = ('REVIEW_STARTED', 'VERDICT_GIVEN', 'APPROVED', 'REVISION_REQUESTED', 'REJECTED')
VERDICTS = ('FAIR', 'OVERPRICED', 'LEAK_TEST_FIRST', 'GAUGE_PHOTO_FIRST', 'UNCLEAR')


def _allow(table: str, column: str, values: tuple[str, ...]) -> None:
    name = op.f(f'ck_{table}_{column}')
    op.drop_constraint(name, table, type_='check')
    op.create_check_constraint(name, table, sa.column(column, sa.String).in_(values))


def _verdict(nullable: bool) -> sa.Column:
    kind = sa.Enum(*VERDICTS, name='verdict', native_enum=False, create_constraint=True, length=32)
    return sa.Column('verdict', kind, nullable=nullable)


def upgrade() -> None:
    _allow('quote_checks', 'status', OLD_STATUSES + NEW_STATUSES)
    _allow('quote_events', 'event_type', OLD_EVENTS + NEW_EVENTS)

    op.add_column('quote_checks', sa.Column('review_due_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('quote_checks', sa.Column('reviewer_id', sa.Uuid(), nullable=True))
    op.add_column('quote_checks', sa.Column('decided_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('quote_checks', sa.Column('revision_of_id', sa.Uuid(), nullable=True))
    op.create_index(op.f('ix_quote_checks_review_due_at'), 'quote_checks', ['review_due_at'], unique=False)
    op.create_unique_constraint(op.f('uq_quote_checks_revision_of_id'), 'quote_checks', ['revision_of_id'])
    op.create_foreign_key(op.f('fk_quote_checks_reviewer_id_users'), 'quote_checks', 'users', ['reviewer_id'], ['id'])
    op.create_foreign_key(op.f('fk_quote_checks_revision_of_id_quote_checks'), 'quote_checks', 'quote_checks', ['revision_of_id'], ['id'])
    # Quotes that arrived before there were reviewers.
    op.execute("UPDATE quote_checks SET review_due_at = sent_at + interval '30 minutes' WHERE sent_at IS NOT NULL")

    op.add_column('quote_lines', sa.Column('added_by_reviewer', sa.Boolean(), server_default=sa.text('false'), nullable=False))
    op.add_column('quote_lines', _verdict(nullable=True))
    op.add_column('quote_lines', sa.Column('fair_min_paise', sa.Integer(), nullable=True))
    op.add_column('quote_lines', sa.Column('fair_max_paise', sa.Integer(), nullable=True))
    op.add_column('quote_lines', sa.Column('reason', sa.String(length=300), nullable=True))
    op.create_check_constraint(
        op.f('ck_quote_lines_fair_range'), 'quote_lines',
        'num_nonnulls(fair_min_paise, fair_max_paise) = 0 OR '
        '(fair_min_paise > 0 AND fair_min_paise <= fair_max_paise)',
    )

    op.create_table('quote_verdicts',
    sa.Column('quote_check_id', sa.Uuid(), nullable=False),
    _verdict(nullable=False),
    sa.Column('reason', sa.String(length=600), nullable=False),
    sa.Column('ask', sa.String(length=300), nullable=True),
    sa.Column('note', sa.String(length=1000), nullable=True),
    sa.Column('source', sa.Enum('REVIEWER', 'BOTH', name='source', native_enum=False, create_constraint=True, length=32), nullable=False),
    sa.Column('reviewer_id', sa.Uuid(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['quote_check_id'], ['quote_checks.id'], name=op.f('fk_quote_verdicts_quote_check_id_quote_checks')),
    sa.ForeignKeyConstraint(['reviewer_id'], ['users.id'], name=op.f('fk_quote_verdicts_reviewer_id_users')),
    sa.PrimaryKeyConstraint('quote_check_id', name=op.f('pk_quote_verdicts'))
    )


def downgrade() -> None:
    """Verdicts are lost, and quotes go back to having been sent."""
    op.drop_table('quote_verdicts')
    op.execute('DELETE FROM quote_lines WHERE added_by_reviewer')
    for column in ('reason', 'fair_max_paise', 'fair_min_paise', 'verdict', 'added_by_reviewer'):
        op.drop_column('quote_lines', column)
    for column in ('revision_of_id', 'decided_at', 'reviewer_id', 'review_due_at'):
        op.drop_column('quote_checks', column)
    op.execute("DELETE FROM quote_events WHERE event_type NOT IN ('CREATED', 'LINK_RENEWED', 'LINK_OPENED', 'QUOTE_SENT')")
    op.execute("UPDATE quote_checks SET status = 'UPLOADED' WHERE status NOT IN ('LINK_SENT', 'UPLOADED')")
    _allow('quote_events', 'event_type', OLD_EVENTS)
    _allow('quote_checks', 'status', OLD_STATUSES)
