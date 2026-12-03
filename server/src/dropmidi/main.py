from contextlib import asynccontextmanager
from datetime import UTC
import os
from pathlib import Path
from typing import Annotated

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from .auth import AuthRateLimiter, COOKIE_NAME, create_session, dummy_hash, password_hash, require_user, token_hash
from .config import Settings
from .database import make_engine, make_session_factory
from .midi import MAX_FILE_BYTES, parse_midi, safe_file_name
from .models import Preference, Song, Track, User, UserSession, now
from .schemas import Credentials, Preferences, SavedSongOut, SongSummaryOut, SongUpdate, UserOut


class PayloadTooLarge(HTTPException):
    def __init__(self):
        super().__init__(413, "The request is too large. MIDI files must be smaller than 20 MB.")


class BodyLimitMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or not scope["path"].startswith("/api/"):
            return await self.app(scope, receive, send)
        limit = MAX_FILE_BYTES + 65536 if scope["path"] == "/api/songs" else 65536
        headers = dict(scope.get("headers", []))
        try:
            declared_size = int(headers.get(b"content-length", b"0"))
        except ValueError:
            declared_size = 0
        if declared_size > limit:
            return await JSONResponse({"detail": "The request is too large. MIDI files must be smaller than 20 MB."}, status_code=413)(scope, receive, send)
        total = 0

        async def limited_receive():
            nonlocal total
            message = await receive()
            if message["type"] == "http.request":
                total += len(message.get("body", b""))
                if total > limit:
                    raise PayloadTooLarge()
            return message

        try:
            await self.app(scope, limited_receive, send)
        except PayloadTooLarge:
            await JSONResponse({"detail": "The request is too large. MIDI files must be smaller than 20 MB."}, status_code=413)(scope, receive, send)


def get_db(request: Request):
    with request.app.state.session_factory() as db:
        yield db


Db = Annotated[Session, Depends(get_db)]


def current_user(request: Request, db: Db) -> User:
    return require_user(request, db)


CurrentUser = Annotated[User, Depends(current_user)]


def timestamp(value):
    return value.replace(tzinfo=UTC).isoformat() if value.tzinfo is None else value.isoformat()


def user_out(user: User) -> dict:
    return {"id": user.id, "username": user.username}


def summary(song: Song) -> dict:
    return {
        "id": song.id, "title": song.title, "fileName": song.file_name,
        "duration": song.duration, "trackCount": song.track_count,
        "noteCount": song.note_count, "position": song.position,
        "createdAt": timestamp(song.created_at), "updatedAt": timestamp(song.updated_at),
    }


def detail(song: Song) -> dict:
    notes = [note for track in song.tracks for note in track.notes]
    return {
        **summary(song), "omittedNotes": song.omitted_notes,
        "notes": sorted(notes, key=lambda note: (note["start"], note["midi"])),
        "tracks": [{"index": track.index, "name": track.name, "instrument": track.instrument, "noteCount": len(track.notes)} for track in song.tracks],
    }


def find_song(db: Session, user: User, song_id: str) -> Song:
    song = db.scalar(select(Song).where(Song.id == song_id, Song.user_id == user.id))
    if song is None:
        raise HTTPException(404, "This song was not found in your library.")
    return song


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    engine = make_engine(settings.database_url)

    @asynccontextmanager
    async def lifespan(_):
        yield
        engine.dispose()

    app = FastAPI(title="dropMIDI API", version="0.2.0", lifespan=lifespan)
    app.state.settings = settings
    app.state.engine = engine
    app.state.session_factory = make_session_factory(engine)
    app.state.auth_limiter = AuthRateLimiter(settings.auth_requests_per_minute)
    app.add_middleware(BodyLimitMiddleware)

    @app.middleware("http")
    async def protect_mutations(request: Request, call_next):
        if request.url.path.startswith("/api/"):
            if request.method not in ("GET", "HEAD", "OPTIONS"):
                origin = request.headers.get("origin")
                own_origin = f"{request.url.scheme}://{request.url.netloc}"
                if (origin and origin not in (*settings.allowed_origins, own_origin)) or request.headers.get("sec-fetch-site") == "cross-site":
                    return JSONResponse({"detail": "This request origin is not allowed."}, status_code=403)
            response = await call_next(request)
            response.headers["Cache-Control"] = "no-store"
            return response
        return await call_next(request)

    @app.get("/api/health")
    def health(db: Db):
        try:
            db.execute(select(User.id).limit(1))
        except SQLAlchemyError:
            return JSONResponse({"status": "unavailable", "detail": "Database unavailable or migrations have not been applied."}, status_code=503)
        return {"status": "ok"}

    @app.post("/api/auth/register", response_model=UserOut, status_code=201)
    def register(credentials: Credentials, request: Request, response: Response, db: Db):
        request.app.state.auth_limiter.check(request)
        user = User(username=credentials.username, password_hash=password_hash.hash(credentials.password))
        db.add(user)
        try:
            db.flush()
            db.add(Preference(user_id=user.id))
            create_session(db, user, response, settings)
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(409, "This username is already taken.") from None
        return user_out(user)

    @app.post("/api/auth/login", response_model=UserOut)
    def login(credentials: Credentials, request: Request, response: Response, db: Db):
        request.app.state.auth_limiter.check(request)
        user = db.scalar(select(User).where(User.username == credentials.username))
        valid = password_hash.verify(credentials.password, user.password_hash if user else dummy_hash)
        if user is None or not valid:
            raise HTTPException(401, "Username or password is incorrect.")
        old_token = request.cookies.get(COOKIE_NAME)
        if old_token:
            db.execute(delete(UserSession).where(UserSession.token_hash == token_hash(old_token)))
        create_session(db, user, response, settings)
        db.commit()
        return user_out(user)

    @app.get("/api/auth/me", response_model=UserOut)
    def me(user: CurrentUser):
        return user_out(user)

    @app.post("/api/auth/logout", status_code=204)
    def logout(request: Request, response: Response, db: Db):
        token = request.cookies.get(COOKIE_NAME)
        if token:
            db.execute(delete(UserSession).where(UserSession.token_hash == token_hash(token)))
            db.commit()
        response.delete_cookie(COOKIE_NAME, path="/api", httponly=True, secure=settings.cookie_secure, samesite="lax")

    @app.get("/api/preferences", response_model=Preferences)
    def preferences(user: CurrentUser, db: Db):
        value = db.get(Preference, user.id)
        return {"volume": value.volume, "showKeyLabels": value.show_key_labels}

    @app.put("/api/preferences", response_model=Preferences)
    def update_preferences(value: Preferences, user: CurrentUser, db: Db):
        preference = db.get(Preference, user.id)
        preference.volume = value.volume
        preference.show_key_labels = value.showKeyLabels
        db.commit()
        return value

    @app.get("/api/songs", response_model=list[SongSummaryOut])
    def list_songs(user: CurrentUser, db: Db):
        songs = db.scalars(select(Song).where(Song.user_id == user.id).order_by(Song.updated_at.desc(), Song.id)).all()
        return [summary(song) for song in songs]

    @app.post("/api/songs", status_code=201, response_model=SavedSongOut)
    def save_song(user: CurrentUser, db: Db, file: Annotated[UploadFile, File()], title: Annotated[str | None, Form()] = None):
        name = safe_file_name(file.filename)
        if not name.lower().endswith((".mid", ".midi")):
            raise HTTPException(422, "Choose a MIDI file ending in .mid or .midi.")
        data = file.file.read(MAX_FILE_BYTES + 1)
        if len(data) > MAX_FILE_BYTES:
            raise HTTPException(413, "Choose a MIDI file smaller than 20 MB.")
        try:
            parsed = parse_midi(data)
        except ValueError as failure:
            raise HTTPException(422, str(failure)) from None
        song_title = (title if title is not None else name).strip()
        if not song_title or len(song_title) > 160:
            raise HTTPException(422, "Use a song title between 1 and 160 characters.")
        song = Song(user_id=user.id, title=song_title, file_name=name, original_midi=data,
                    duration=parsed["duration"], track_count=parsed["track_count"], note_count=parsed["note_count"], omitted_notes=parsed["omitted_notes"])
        song.tracks = [Track(index=track["index"], name=track["name"], instrument=track["instrument"], notes=track["notes"]) for track in parsed["tracks"]]
        db.add(song)
        db.commit()
        return detail(song)

    @app.get("/api/songs/{song_id}", response_model=SavedSongOut)
    def get_song(song_id: str, user: CurrentUser, db: Db):
        return detail(find_song(db, user, song_id))

    @app.patch("/api/songs/{song_id}", response_model=SongSummaryOut)
    def update_song(song_id: str, values: SongUpdate, user: CurrentUser, db: Db):
        song = find_song(db, user, song_id)
        if values.position is not None:
            if values.position > song.duration:
                raise HTTPException(422, "Playback position must be within the song duration.")
            song.position = values.position
        if values.title is not None:
            song.title = values.title
        song.updated_at = now()
        db.commit()
        return summary(song)

    @app.delete("/api/songs/{song_id}", status_code=204)
    def remove_song(song_id: str, user: CurrentUser, db: Db):
        db.delete(find_song(db, user, song_id))
        db.commit()

    @app.get("/api/songs/{song_id}/file")
    def download_song(song_id: str, user: CurrentUser, db: Db):
        song = find_song(db, user, song_id)
        from urllib.parse import quote
        return Response(song.original_midi, media_type="audio/midi", headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(song.file_name)}"})

    static_dir = Path(os.getenv("STATIC_DIR", Path(__file__).resolve().parents[3] / "dist"))
    if (static_dir / "index.html").is_file():
        # API routes are registered first. StaticFiles does not turn API 404s into HTML.
        app.mount("/", StaticFiles(directory=static_dir, html=True), name="frontend")
    return app


app = create_app()
