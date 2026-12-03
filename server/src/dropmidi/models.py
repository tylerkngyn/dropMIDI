from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import Boolean, CheckConstraint, DateTime, Float, ForeignKey, Integer, JSON, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def now() -> datetime:
    return datetime.now(UTC)


def identifier() -> str:
    return str(uuid4())


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=identifier)
    username: Mapped[str] = mapped_column(String(32), nullable=False, unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, nullable=False)


class UserSession(Base):
    __tablename__ = "user_sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)


class Preference(Base):
    __tablename__ = "preferences"
    __table_args__ = (CheckConstraint("volume >= 0 AND volume <= 1", name="preference_volume_range"),)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    volume: Mapped[float] = mapped_column(Float, default=0.8, nullable=False)
    show_key_labels: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Song(Base):
    __tablename__ = "songs"
    __table_args__ = (
        CheckConstraint("duration > 0", name="song_duration_positive"),
        CheckConstraint("position >= 0 AND position <= duration", name="song_position_range"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=identifier)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    original_midi: Mapped[bytes] = mapped_column(LargeBinary, nullable=False, deferred=True)
    duration: Mapped[float] = mapped_column(Float, nullable=False)
    track_count: Mapped[int] = mapped_column(Integer, nullable=False)
    note_count: Mapped[int] = mapped_column(Integer, nullable=False)
    omitted_notes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    position: Mapped[float] = mapped_column(Float, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now, nullable=False)
    tracks: Mapped[list["Track"]] = relationship(cascade="all, delete-orphan", passive_deletes=True, order_by="Track.index")


class Track(Base):
    __tablename__ = "tracks"
    __table_args__ = (UniqueConstraint("song_id", "index", name="track_song_index_unique"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=identifier)
    song_id: Mapped[str] = mapped_column(ForeignKey("songs.id", ondelete="CASCADE"), nullable=False, index=True)
    index: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    instrument: Mapped[int] = mapped_column(Integer, nullable=False)
    notes: Mapped[list[dict]] = mapped_column(JSON, nullable=False)

