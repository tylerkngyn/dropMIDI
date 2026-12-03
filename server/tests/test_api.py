from datetime import UTC, datetime, timedelta
from io import BytesIO

from fastapi.testclient import TestClient
import pretty_midi
import pytest
from sqlalchemy import func, select, update

from dropmidi.auth import COOKIE_NAME, token_hash
from dropmidi.config import Settings
from dropmidi.main import create_app
from dropmidi.midi import MAX_FILE_BYTES
from dropmidi.models import Song, Track, User, UserSession
from conftest import register


def upload(client, data, name="demo.mid"):
    return client.post("/api/songs", files={"file": (name, data, "audio/midi")})


def test_accounts_are_hashed_and_cookies_are_private(environment):
    client, app, prefix = environment
    response = client.post("/api/auth/register", json={"username": prefix.upper(), "password": "test-passphrase-123"})
    assert response.status_code == 201
    assert response.json()["username"] == prefix
    assert set(response.json()) == {"id", "username"}
    assert "HttpOnly" in response.headers["set-cookie"]
    assert "SameSite=lax" in response.headers["set-cookie"]
    assert "Path=/api" in response.headers["set-cookie"]
    assert client.get("/api/auth/me").json()["username"] == prefix
    with app.state.session_factory() as db:
        user = db.scalar(select(User).where(User.username == prefix))
        assert user.password_hash.startswith("$argon2id$")
        assert user.password_hash != "test-passphrase-123"
        session = db.scalar(select(UserSession).where(UserSession.user_id == user.id))
        assert session.token_hash != client.cookies.get(COOKIE_NAME)
        assert session.token_hash == token_hash(client.cookies.get(COOKIE_NAME))


def test_duplicate_username_and_bad_credentials(environment):
    client, _, prefix = environment
    register(client, prefix)
    assert client.post("/api/auth/register", json={"username": prefix.upper(), "password": "another-long-password"}).status_code == 409
    assert client.post("/api/auth/login", json={"username": prefix, "password": "incorrect-password"}).status_code == 401
    assert client.post("/api/auth/login", json={"username": prefix + "x", "password": "incorrect-password"}).status_code == 401
    assert client.post("/api/auth/login", json={"username": prefix, "password": "test-passphrase-123"}).status_code == 200


def test_registration_validates_username_and_password(environment):
    client, _, _ = environment
    assert client.post("/api/auth/register", json={"username": "ab", "password": "test-passphrase-123"}).status_code == 422
    assert client.post("/api/auth/register", json={"username": "invalid name", "password": "test-passphrase-123"}).status_code == 422
    assert client.post("/api/auth/register", json={"username": "valid", "password": "short"}).status_code == 422


def test_logout_revokes_replayed_session_and_expired_sessions_fail(environment):
    client, app, prefix = environment
    register(client, prefix)
    old_token = client.cookies.get(COOKIE_NAME)
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").status_code == 401
    client.cookies.set(COOKIE_NAME, old_token)
    assert client.get("/api/auth/me").status_code == 401
    client.cookies.clear()
    client.post("/api/auth/login", json={"username": prefix, "password": "test-passphrase-123"})
    with app.state.session_factory() as db:
        db.execute(update(UserSession).where(UserSession.token_hash == token_hash(client.cookies.get(COOKIE_NAME))).values(expires_at=datetime.now(UTC) - timedelta(seconds=1)))
        db.commit()
    assert client.get("/api/auth/me").status_code == 401


def test_song_crud_and_preferences_survive_new_app_instance(environment, midi_bytes):
    client, app, prefix = environment
    register(client, prefix)
    saved = upload(client, midi_bytes).json()
    assert saved["noteCount"] == 28
    assert saved["trackCount"] == 2
    assert saved["duration"] == pytest.approx(9.5)
    assert len(saved["notes"]) == 28
    assert all(0 < note["velocity"] <= 1 for note in saved["notes"])
    assert len(saved["tracks"]) == 2
    assert client.patch(f"/api/songs/{saved['id']}", json={"title": "My practice song", "position": 3.25}).status_code == 200
    assert client.put("/api/preferences", json={"volume": 0.35, "showKeyLabels": False}).status_code == 200
    restarted = create_app(app.state.settings)
    with TestClient(restarted) as fresh:
        fresh.cookies.set(COOKIE_NAME, client.cookies.get(COOKIE_NAME))
        restored = fresh.get(f"/api/songs/{saved['id']}").json()
        assert restored["title"] == "My practice song"
        assert restored["position"] == 3.25
        assert fresh.get("/api/preferences").json() == {"volume": 0.35, "showKeyLabels": False}
        assert fresh.get(f"/api/songs/{saved['id']}/file").content == midi_bytes
        assert len(fresh.get("/api/songs").json()) == 1
        assert fresh.delete(f"/api/songs/{saved['id']}").status_code == 204
        assert fresh.get("/api/songs").json() == []
    with app.state.session_factory() as db:
        assert db.scalar(select(func.count()).select_from(Track).where(Track.song_id == saved["id"])) == 0


def test_all_song_endpoints_enforce_owner_isolation(environment, midi_bytes):
    client, app, prefix = environment
    register(client, prefix)
    song = upload(client, midi_bytes).json()
    with TestClient(app) as other:
        register(other, prefix + "b")
        assert other.get("/api/songs").json() == []
        assert other.get(f"/api/songs/{song['id']}").status_code == 404
        assert other.get(f"/api/songs/{song['id']}/file").status_code == 404
        assert other.patch(f"/api/songs/{song['id']}", json={"title": "Stolen"}).status_code == 404
        assert other.delete(f"/api/songs/{song['id']}").status_code == 404
        other.put("/api/preferences", json={"volume": 0.1, "showKeyLabels": False})
    assert client.get("/api/preferences").json() == {"volume": 0.8, "showKeyLabels": True}
    assert client.get(f"/api/songs/{song['id']}").status_code == 200


def test_every_private_endpoint_rejects_anonymous_requests(environment, midi_bytes):
    client, _, _ = environment
    assert client.get("/api/songs").status_code == 401
    assert upload(client, midi_bytes).status_code == 401
    assert client.get("/api/preferences").status_code == 401
    assert client.get("/api/songs/unknown").status_code == 401


def test_server_reparses_midi_and_validates_mutations(environment, midi_bytes):
    client, _, prefix = environment
    register(client, prefix)
    song = upload(client, midi_bytes, "../../my-song.MIDI").json()
    assert song["fileName"] == "my-song.MIDI"
    assert upload(client, b"not a midi").status_code == 422
    assert upload(client, midi_bytes, "not-midi.txt").status_code == 422
    assert client.patch(f"/api/songs/{song['id']}", json={"position": 10000}).status_code == 422
    assert client.patch(f"/api/songs/{song['id']}", json={"title": "  "}).status_code == 422
    assert client.patch(f"/api/songs/{song['id']}", json={"noteCount": 999}).status_code == 422
    assert client.put("/api/preferences", json={"volume": 2, "showKeyLabels": True}).status_code == 422
    assert client.put("/api/preferences", json={"volume": 0.5, "showKeyLabels": True, "extra": True}).status_code == 422


def test_upload_limit_and_no_playable_notes(environment):
    client, _, prefix = environment
    register(client, prefix)
    assert upload(client, b"MThd" + bytes(MAX_FILE_BYTES)).status_code == 413
    assert upload(client, b"MThd" + bytes(MAX_FILE_BYTES + 65536)).status_code == 413
    midi = pretty_midi.PrettyMIDI()
    instrument = pretty_midi.Instrument(0)
    instrument.notes.append(pretty_midi.Note(100, 12, 0, 1))
    midi.instruments.append(instrument)
    stream = BytesIO()
    midi.write(stream)
    response = upload(client, stream.getvalue())
    assert response.status_code == 422
    assert "No playable piano" in response.json()["detail"]


def test_mutations_reject_cross_origin_requests(environment):
    client, _, prefix = environment
    response = client.post("/api/auth/register", json={"username": prefix, "password": "test-passphrase-123"}, headers={"Origin": "https://attacker.example"})
    assert response.status_code == 403
    response = client.post("/api/auth/register", json={"username": prefix, "password": "test-passphrase-123"}, headers={"Origin": "http://127.0.0.1:5173"})
    assert response.status_code == 201
    assert response.headers["cache-control"] == "no-store"


def test_streamed_requests_cannot_bypass_body_limit(environment):
    client, _, _ = environment
    response = client.post("/api/auth/login", content=(b"x" * 40000 for _ in range(2)), headers={"Content-Type": "application/json"})
    assert response.status_code == 413


def test_authentication_is_rate_limited(environment):
    client, app, prefix = environment
    app.state.auth_limiter.maximum = 1
    assert client.post("/api/auth/login", json={"username": prefix, "password": "incorrect-password"}).status_code == 401
    limited = client.post("/api/auth/login", json={"username": prefix, "password": "incorrect-password"})
    assert limited.status_code == 429
    assert limited.headers["retry-after"] == "60"


def test_health_requires_applied_migrations(environment, tmp_path):
    client, _, _ = environment
    assert client.get("/api/health").json() == {"status": "ok"}
    with TestClient(create_app(Settings(database_url=f"sqlite:///{tmp_path / 'empty.db'}"))) as empty:
        assert empty.get("/api/health").status_code == 503
