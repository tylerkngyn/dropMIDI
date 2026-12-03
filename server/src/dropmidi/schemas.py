from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, field_validator


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: Annotated[str, Field(min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9_.-]+$")]
    password: Annotated[str, Field(min_length=12, max_length=128)]

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        return value.lower()


class UserOut(BaseModel):
    id: str
    username: str


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid")
    volume: Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)] = 0.8
    showKeyLabels: bool = True


class SongUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: Annotated[str | None, Field(min_length=1, max_length=160)] = None
    position: Annotated[float | None, Field(ge=0, allow_inf_nan=False)] = None

    @field_validator("title")
    @classmethod
    def trim_title(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("The song title cannot be blank.")
        return value.strip() if value else value


class MidiNoteOut(BaseModel):
    id: str
    midi: int
    start: float
    duration: float
    velocity: float
    track: int


class TrackOut(BaseModel):
    index: int
    name: str
    instrument: int
    noteCount: int


class SongSummaryOut(BaseModel):
    id: str
    title: str
    fileName: str
    duration: float
    trackCount: int
    noteCount: int
    position: float
    createdAt: str
    updatedAt: str


class SavedSongOut(SongSummaryOut):
    notes: list[MidiNoteOut]
    tracks: list[TrackOut]
    omittedNotes: int

