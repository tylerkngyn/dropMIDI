import os
from pathlib import Path
from uuid import uuid4

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import delete

from dropmidi.config import Settings
from dropmidi.main import create_app
from dropmidi.models import User

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def environment(tmp_path):
    url = os.getenv("TEST_DATABASE_URL") or os.getenv("DATABASE_URL") or f"sqlite:///{tmp_path / 'library.db'}"
    settings = Settings(database_url=url, auth_requests_per_minute=1000)
    config = Config(str(ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    command.upgrade(config, "head")
    app = create_app(settings)
    prefix = f"test_{uuid4().hex[:12]}"
    with TestClient(app) as client:
        yield client, app, prefix
    with app.state.session_factory() as db:
        db.execute(delete(User).where(User.username.like(prefix + "%")))
        db.commit()
    app.state.engine.dispose()


@pytest.fixture
def midi_bytes():
    return (ROOT.parent / "public" / "demo.mid").read_bytes()


def register(client, username):
    response = client.post("/api/auth/register", json={"username": username, "password": "test-passphrase-123"})
    assert response.status_code == 201, response.text
    return response.json()

