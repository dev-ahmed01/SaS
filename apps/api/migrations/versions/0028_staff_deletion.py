"""Track permanently deleted staff identities without breaking CRM history.

Revision ID: 0028_staff_deletion
Revises: 0027_field_options
"""
import sqlalchemy as sa
from alembic import op

revision = "0028_staff_deletion"
down_revision = "0027_field_options"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("admin_users", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("admin_users", "deleted_at")
