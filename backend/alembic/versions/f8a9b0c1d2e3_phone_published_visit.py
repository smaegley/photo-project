"""Publish date and visit record for the phone experience (SPEC §16.7, slice 1).

`photo.published_at` is when the family could first see a photo; `user.visit_at` /
`user.prev_visit_at` are what "new since your last visit" is measured from. Additive.
Existing visible and culled rows are backfilled from `imported_at` (slides have none
and stay null, so they are never "new"); pending rows stay null until published.

Revision ID: f8a9b0c1d2e3
Revises: e7f8a9b0c1d2
Create Date: 2026-12-26
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "f8a9b0c1d2e3"
down_revision: Union[str, None] = "e7f8a9b0c1d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("photo", schema=None) as batch_op:
        batch_op.add_column(sa.Column("published_at", sa.DateTime(), nullable=True))
        batch_op.create_index("ix_photo_published_at", ["published_at"])
    with op.batch_alter_table("user", schema=None) as batch_op:
        batch_op.add_column(sa.Column("visit_at", sa.DateTime(), nullable=True))
        batch_op.add_column(sa.Column("prev_visit_at", sa.DateTime(), nullable=True))
    op.execute("UPDATE photo SET published_at = imported_at WHERE visibility != 'pending'")


def downgrade() -> None:
    with op.batch_alter_table("user", schema=None) as batch_op:
        batch_op.drop_column("prev_visit_at")
        batch_op.drop_column("visit_at")
    with op.batch_alter_table("photo", schema=None) as batch_op:
        batch_op.drop_index("ix_photo_published_at")
        batch_op.drop_column("published_at")
