"""Mark every seeded demo row, so the API can refuse to delete it.

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-28
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013"
down_revision: str | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

DEMO_COLUMN = "is_demo"
DEMO_TABLES = ("course", "lecture", "material", "task", "question", "examtemplate", "mockexam")

# What the seed had inserted by this revision, frozen here because the seed may change later.
EASS_CODE = "EASS"
ALG_CODE = "ALG-101"
EASS_NAME = "Engineering of Advanced Software Solutions"
ALG_NAME = "אלגוריתמים 1"
LECTURE_HASHES = (
    "18e383c6366279eb4bec93ea039fc8c1b491e5e84a35b46203958743df1767c7",
    "518ec830bb08c9f130a7628a448ba1364847a8c3d04d2f13d5fd3a04d9ca5471",
    "109624626045bd1f20d6772818c56a48e90f3d2cd89be66a4d10a9a4fbcde2a0",
    "3cb2457976552eda6cbc33621c178f2a7f200d2df6b75fe69645daecbe0f656f",
    "06b870dc729d9eb1a4af2408ba87a54ff7f952d5cee689d04a78c185bab68940",
    "251280e00d58a12345e9e0401b7d84ee8cef21fbe2af020005a75237a993e961",
    "65668b082f917993c7ac646eb804a2c2454df28836d1614ed01d1c168746a38d",
    "caef4e913eecc4992d8c7ed03980a2cc2f770e704fc6dfce373a3c9951c25666",
    "623ea546562daa54d9f9177599f4b6898c3d0330e02f30f813c5d52f403350eb",
    "d4dc6a8bd5d07ed5e6253269193674f32ece2bc7a2e74ce31678acf68083f8a1",
    "2108fec1e4f60f72ca809316d6caa709d96ee37938b6883e396634d3528a7be8",
    "1e9323ff71b546367a39625fb40e58efc3921dc62b4e0f973f9a0d498380e354",
    "cc049466bd7abf75c4931ad4c79ad2d66b343fceb7f25c399a5cbb0ef8c9f6dc",
    "aa5d63f8ff663ff6578f260129047439441c5805da66109d835e81045a95d97a",
)
MATERIAL_HASH = "95362978515b878204c79281e2ba7996eefcd4c0d21837905caa73b7375522cd"
TASK_TITLES = (
    "EX1: Backend",
    "EX2: Frontend + backend",
    "EX3: Complete product",
    "Open-source evidence: 3 merged PRs",
)

# Name and code must both match, so a student's own course that shares a code stays deletable.
MARK_COURSES = """
UPDATE course SET is_demo = 1
WHERE (name = :eass_name AND code = :eass) OR (name = :alg_name AND code = :alg)
"""
MARK_LECTURES = """
UPDATE lecture SET is_demo = 1
WHERE course_id IN (SELECT id FROM course WHERE is_demo) AND sha256 IN :hashes
"""
MARK_MATERIALS = """
UPDATE material SET is_demo = 1
WHERE course_id IN (SELECT id FROM course WHERE is_demo) AND sha256 = :hash
"""
MARK_TASKS = """
UPDATE task SET is_demo = 1
WHERE course_id IN (SELECT id FROM course WHERE is_demo AND code = :eass)
  AND origin = 'MANUAL' AND title IN :titles
"""
# The app has no form for writing a question, so a manual one in this course came from the seed.
MARK_QUESTIONS = """
UPDATE question SET is_demo = 1
WHERE course_id IN (SELECT id FROM course WHERE is_demo AND code = :eass) AND source = 'manual'
"""
MARK_TEMPLATES = """
UPDATE examtemplate SET is_demo = 1
WHERE course_id IN (SELECT id FROM course WHERE is_demo AND code = :alg)
"""
# The seed dates its exam days before the lectures it inserts; a generated exam always comes after.
MARK_MOCK_EXAMS = """
UPDATE mockexam SET is_demo = 1
WHERE course_id IN (SELECT id FROM course WHERE is_demo AND code = :alg)
  AND created_at < (
    SELECT MIN(created_at) FROM lecture WHERE lecture.course_id = mockexam.course_id
  )
"""


def upgrade() -> None:
    """Add ``is_demo`` (default false) to every seeded table and set it on the seeded rows."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    for table in DEMO_TABLES:
        if DEMO_COLUMN not in {col["name"] for col in inspector.get_columns(table)}:
            op.add_column(
                table,
                sa.Column(DEMO_COLUMN, sa.Boolean(), nullable=False, server_default=sa.false()),
            )
    eass, alg = {"eass": EASS_CODE}, {"alg": ALG_CODE}
    names = {"eass_name": EASS_NAME, "alg_name": ALG_NAME}
    bind.execute(sa.text(MARK_COURSES), {**eass, **alg, **names})
    bind.execute(
        sa.text(MARK_LECTURES).bindparams(sa.bindparam("hashes", expanding=True)),
        {"hashes": LECTURE_HASHES},
    )
    bind.execute(sa.text(MARK_MATERIALS), {"hash": MATERIAL_HASH})
    bind.execute(
        sa.text(MARK_TASKS).bindparams(sa.bindparam("titles", expanding=True)),
        {**eass, "titles": TASK_TITLES},
    )
    bind.execute(sa.text(MARK_QUESTIONS), eass)
    bind.execute(sa.text(MARK_TEMPLATES), alg)
    bind.execute(sa.text(MARK_MOCK_EXAMS), alg)


def downgrade() -> None:
    """Remove ``is_demo`` from every table.

    Developer note: no batch mode here. It rebuilds the table, and dropping the old ``course``
    would cascade to every lecture, task and question.
    """
    for table in DEMO_TABLES:
        op.drop_column(table, DEMO_COLUMN)
