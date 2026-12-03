# dropMIDI

An 88-key falling-note piano roll with a private song library. Import a MIDI,
watch its notes reach the keyboard, and save it to pick up where you left off.

![dropMIDI playing its included demo](docs/preview.png)

## Features

- Import `.mid` and `.midi` files with drag and drop or the file picker.
- Parse notes from multiple tracks in the browser, including MIDI tempo changes.
- Render an accurate A0–C8 keyboard, duration-scaled falling notes, and active-key highlights with HTML Canvas.
- Play sampled piano audio with MIDI velocity and independent overlapping voices.
- Pause, stop, seek, and replay using an audio-clock timeline.
- Try an included original two-track demo without finding a MIDI file first.
- Play local MIDI files without an account. Files upload only when you choose **Save to library**.
- Create an account and save, rename, reopen, or delete songs in your private library.
- Restore playback position, volume, and key-label preferences across sign-ins.
- Parse and validate saved MIDI files on the server with `pretty_midi`, retaining track metadata.

## Run locally

Use Node.js 22.12 or newer, Python 3.12, and [uv](https://docs.astral.sh/uv/getting-started/installation/).

```sh
npm ci
npm run api:setup
npm run dev:full
```

Open the Vite URL (normally `http://127.0.0.1:5173`). Choose a MIDI file or
**Try the demo**, wait for **Piano ready**, and press **Play**. Playback begins
with a 2.5-second visual lead-in. Seeking pauses playback; press Play to continue.

Under **My library**, create an account with a username and a password of at
least 12 characters. Choose **Save to library** to upload the current MIDI.
Saved songs remember your playback position when you pause or seek, periodically
while playing, and when you switch songs. Volume and key-label changes save to
your account automatically. Choose **Open** to resume a saved song.

The quick local setup uses SQLite in `server/.local/`. Files, database data, and
sessions survive server restarts. Set `DATABASE_URL` to a PostgreSQL connection
string to use PostgreSQL instead. `npm run dev` starts just the frontend; local
playback remains available when the API is offline.

## Run the PostgreSQL stack

With Docker Compose installed:

```sh
cp .env.example .env
docker compose up --build
```

Open `http://localhost:8000`. Compose builds the frontend, runs the FastAPI API,
applies Alembic migrations, and stores PostgreSQL data in a named volume.
`docker compose down` stops the stack while retaining saved accounts and songs.
The database is not exposed on a host port; the app binds to localhost.

For an existing PostgreSQL server, set
`DATABASE_URL=postgresql+psycopg://USER:PASSWORD@HOST:5432/DATABASE` before
running `npm run dev:api`. Migrations apply before the API starts.

For an HTTPS deployment, use a unique database password, set `COOKIE_SECURE=true`,
and set `ALLOWED_ORIGINS` to your exact application origin. Its value is a
comma-separated list. The example environment is for local development.

## Build and validate

```sh
npm test
npm run build
npm run test:api
npx playwright install chromium
npm run test:e2e
npm run test:fullstack
```

`npm run check` runs frontend unit tests, the type-checked production build, and
local-player browser tests. `npm run test:api` exercises authentication, ownership,
MIDI parsing, CRUD, preferences, session revocation, and database persistence.
Backend tests use `TEST_DATABASE_URL` or `DATABASE_URL` when supplied; they
otherwise use isolated temporary SQLite databases.

`npm run test:fullstack` starts the real API and production frontend, then tests
account creation, MIDI saving, renaming, restored playback/settings, deletion,
and isolation between accounts. It uses a disposable database in
`server/.local/fullstack-tests.db` unless `DATABASE_URL` is set.
Use a **dedicated test database**: backend tests apply migrations and create
temporary test accounts, removing their fixture data when they finish.
CI supplies a PostgreSQL service and runs both backend and browser suites.

For hosting under a subdirectory, build with `npm run build -- --base=/dropMIDI/`.
Samples, the demo, and the icon use Vite's configured base URL. Deploy `dist/`
to a static host for local playback, or let FastAPI serve it alongside `/api`
for saved libraries. In production, `STATIC_DIR` can override the frontend path.

## How it works

React and TypeScript provide the interface; `@tonejs/midi` parses MIDI tracks
and tempo maps. Canvas draws the piano roll on animation frames. Tone.js
provides the audio context, sample loading, and scheduler clock; independent
Web Audio buffer sources schedule note starts and releases ahead of rendering.
The same audio clock supplies the visual timeline, and each note has its own
voice so overlapping notes of the same pitch remain independent.

FastAPI exposes authenticated library and preference endpoints. SQLAlchemy
persists account ownership, original MIDI bytes, parsed tracks/notes, and
settings. Alembic versions the schema. Server-side parsing derives timing and
metadata from the uploaded file rather than trusting client-supplied notes.

```mermaid
erDiagram
  User ||--o{ Session : authenticates
  User ||--|| Preference : configures
  User ||--o{ Song : owns
  Song ||--o{ Track : contains
```

Passwords are hashed with Argon2. Sessions use random opaque tokens in HttpOnly,
SameSite cookies; only token hashes are stored in the database. Logout revokes
the server-side session. Every song operation checks its owner, and mutation
requests check the browser origin. Authentication attempts are rate-limited per
process; a multi-worker deployment should enforce a shared limit at its proxy.

API documentation is available at `http://127.0.0.1:8000/docs`. Key routes:

| Endpoint | Purpose |
| --- | --- |
| `POST /api/auth/register`, `/login`, `/logout` | Account and session lifecycle |
| `GET /api/auth/me` | Current account |
| `GET`, `POST /api/songs` | List or save private songs |
| `GET`, `PATCH`, `DELETE /api/songs/{id}` | Open, rename, update position, or remove a song |
| `GET /api/songs/{id}/file` | Download the original MIDI |
| `GET`, `PUT /api/preferences` | Restore and update playback settings |
| `GET /api/health` | Check database availability and migrations |

Thirty piano recordings cover all 88 keys using nearest-sample pitch shifting.
Velocity changes gain; the recordings use a single sampled velocity layer.

## Scope

All imported tracks play as piano. Instrument changes, sustain pedal and other
MIDI controller events are not reproduced. Notes outside A0–C8 and notes with
no duration are skipped and reported. Files are limited to 20 MB.
Seeking into a held note resumes the corresponding point in its piano sample;
notes longer than the available recording naturally decay.

This version focuses on MIDI visualization, playback, and a private saved
library. It does not include editing, recording, live MIDI input, password
recovery, or email verification. Account sessions expire after seven days.

## Credits and license

Application code and the original **First light** demo: [MIT](LICENSE).
Piano recordings: **Salamander Grand Piano by Alexander Holm**, licensed under
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), distributed through
the Tone.js audio repository. [Sample attribution, source pin, and checksums](public/samples/README.md).
