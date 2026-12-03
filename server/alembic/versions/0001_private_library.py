"""Create accounts, revocable sessions, private MIDI libraries, and preferences."""
from alembic import op
import sqlalchemy as sa

revision = "0001_private_library"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("users",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("username", sa.String(32), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_users_username", "users", ["username"], unique=True)
    op.create_table("user_sessions",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_user_sessions_user_id", "user_sessions", ["user_id"])
    op.create_index("ix_user_sessions_expires_at", "user_sessions", ["expires_at"])
    op.create_table("preferences",
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("volume", sa.Float(), nullable=False),
        sa.Column("show_key_labels", sa.Boolean(), nullable=False),
        sa.CheckConstraint("volume >= 0 AND volume <= 1", name="preference_volume_range"))
    op.create_table("songs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("file_name", sa.String(255), nullable=False),
        sa.Column("original_midi", sa.LargeBinary(), nullable=False),
        sa.Column("duration", sa.Float(), nullable=False),
        sa.Column("track_count", sa.Integer(), nullable=False),
        sa.Column("note_count", sa.Integer(), nullable=False),
        sa.Column("omitted_notes", sa.Integer(), nullable=False),
        sa.Column("position", sa.Float(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("duration > 0", name="song_duration_positive"),
        sa.CheckConstraint("position >= 0 AND position <= duration", name="song_position_range"))
    op.create_index("ix_songs_user_id", "songs", ["user_id"])
    op.create_table("tracks",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("song_id", sa.String(36), sa.ForeignKey("songs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("index", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("instrument", sa.Integer(), nullable=False),
        sa.Column("notes", sa.JSON(), nullable=False),
        sa.UniqueConstraint("song_id", "index", name="track_song_index_unique"))
    op.create_index("ix_tracks_song_id", "tracks", ["song_id"])


def downgrade():
    op.drop_table("tracks")
    op.drop_table("songs")
    op.drop_table("preferences")
    op.drop_table("user_sessions")
    op.drop_table("users")
