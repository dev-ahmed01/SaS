"""Permit independent sponsorship records sharing a mobile number.

Revision ID: 0029_shared_prospect_mobile
Revises: 0028_staff_deletion
"""
import sqlalchemy as sa
from alembic import op

revision = "0029_shared_prospect_mobile"
down_revision = "0028_staff_deletion"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index(
        "ix_prospects_org_mobile", "prospects",
        ["organization_id", "mobile_number"], unique=False,
    )
    op.drop_index("uq_prospects_org_mobile", table_name="prospects")


def downgrade() -> None:
    bind = op.get_bind()
    groups = bind.scalar(sa.text("""
        SELECT COUNT(*) FROM (
            SELECT organization_id, mobile_number
            FROM prospects
            GROUP BY organization_id, mobile_number
            HAVING COUNT(*) > 1
        ) AS shared_contacts
    """))
    if groups:
        raise RuntimeError(
            "Cannot restore unique prospect phones while shared sponsorship records exist. "
            "Review the separate agreements and their financial history first."
        )
    op.create_index(
        "uq_prospects_org_mobile", "prospects",
        ["organization_id", "mobile_number"], unique=True,
    )
    op.drop_index("ix_prospects_org_mobile", table_name="prospects")
