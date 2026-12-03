from collections import defaultdict, deque
from datetime import UTC, datetime, timedelta
from hashlib import sha256
import secrets
from threading import Lock
from time import monotonic

from fastapi import HTTPException, Request, Response
from pwdlib import PasswordHash
from sqlalchemy import delete
from sqlalchemy.orm import Session

from .models import User, UserSession

COOKIE_NAME = "dropmidi_session"
password_hash = PasswordHash.recommended()
dummy_hash = password_hash.hash(secrets.token_urlsafe(32))


class AuthRateLimiter:
    """Bound per-process login/signup work; use an edge limiter when scaling workers."""
    def __init__(self, maximum: int):
        self.maximum = maximum
        self.attempts = defaultdict(deque)
        self.lock = Lock()

    def check(self, request: Request) -> None:
        key = request.client.host if request.client else "unknown"
        now = monotonic()
        with self.lock:
            # Keep the map bounded, including when a public API receives many IPs.
            for old_key in list(self.attempts):
                if not self.attempts[old_key] or self.attempts[old_key][-1] <= now - 60:
                    del self.attempts[old_key]
            entries = self.attempts[key]
            while entries and entries[0] <= now - 60:
                entries.popleft()
            if len(entries) >= self.maximum:
                raise HTTPException(429, "Too many sign-in attempts. Try again in a minute.", headers={"Retry-After": "60"})
            entries.append(now)


def token_hash(token: str) -> str:
    return sha256(token.encode()).hexdigest()


def create_session(db: Session, user: User, response: Response, settings) -> None:
    db.execute(delete(UserSession).where(UserSession.expires_at <= datetime.now(UTC)))
    token = secrets.token_urlsafe(32)
    expires = datetime.now(UTC) + timedelta(days=settings.session_days)
    db.add(UserSession(token_hash=token_hash(token), user_id=user.id, expires_at=expires))
    response.set_cookie(
        COOKIE_NAME, token, max_age=settings.session_days * 86400,
        expires=expires, httponly=True, secure=settings.cookie_secure,
        samesite="lax", path="/api",
    )


def require_user(request: Request, db: Session) -> User:
    token = request.cookies.get(COOKIE_NAME)
    if not token or len(token) > 200:
        raise HTTPException(401, "Sign in to access your library.")
    session = db.get(UserSession, token_hash(token))
    if session is None:
        raise HTTPException(401, "Your session has expired. Sign in again.")
    expires = session.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=UTC)
    if expires <= datetime.now(UTC):
        db.delete(session)
        db.commit()
        raise HTTPException(401, "Your session has expired. Sign in again.")
    user = db.get(User, session.user_id)
    if user is None:
        raise HTTPException(401, "Sign in to access your library.")
    return user

