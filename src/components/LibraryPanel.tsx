import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { MidiSong } from '../lib/midi';
import { api, ApiError, type SavedSong, type SongSummary, type User } from '../lib/api';
import { formatTime } from './PlaybackControls';
import '../library.css';

interface LibraryPanelProps {
  currentSong: MidiSong | null;
  currentSongId: string | null;
  position: number;
  isPlaying: boolean;
  onOpen: (song: SavedSong) => void;
  onSave: (song: SavedSong) => void;
  onRemove: (id: string) => void;
  onSessionChange: (user: User | null) => void;
  beforeSignOut?: () => Promise<unknown>;
}

type Phase = 'loading' | 'guest' | 'online' | 'offline';

export default function LibraryPanel(props: LibraryPanelProps) {
  const { currentSong, currentSongId, position, isPlaying } = props;
  const [phase, setPhase] = useState<Phase>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [showAuth, setShowAuth] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; original: string; title: string } | null>(null);
  const generation = useRef(0);
  const mounted = useRef(false);
  const latest = useRef(props);
  latest.current = props;
  const positions = useRef(new Map<string, number>());
  const savedPositions = useRef(new Map<string, number>());
  const positionQueues = useRef(new Map<string, Promise<void>>());
  const removed = useRef(new Set<string>());
  if (currentSongId) positions.current.set(currentSongId, Math.max(0, Math.min(position, currentSong?.duration ?? 0)));

  const endSession = (notice = '') => {
    generation.current++;
    setUser(null);
    setSongs([]);
    setPhase('guest');
    setEditing(null);
    setPassword('');
    setPending(null);
    setMessage(notice);
    savedPositions.current.clear();
    positions.current.clear();
    latest.current.onSessionChange(null);
  };

  const handleFailure = (cause: unknown) => {
    if (cause instanceof ApiError && cause.status === 401) {
      endSession('Your session has ended. Sign in again to use your library.');
      return;
    }
    setError(cause instanceof Error ? cause.message : 'The request could not be completed. Try again.');
  };

  const loadSession = async () => {
    const request = ++generation.current;
    setPhase('loading');
    setError(null);
    try {
      const account = await api.getMe();
      const library = await api.listSongs();
      if (!mounted.current || request !== generation.current) return;
      library.forEach(song => savedPositions.current.set(song.id, song.position));
      setUser(account);
      setSongs(library);
      setPhase('online');
      latest.current.onSessionChange(account);
    } catch (cause) {
      if (!mounted.current || request !== generation.current) return;
      if (cause instanceof ApiError && cause.status === 401) endSession();
      else {
        setPhase('offline');
        setUser(null);
        setSongs([]);
        latest.current.onSessionChange(null);
      }
    }
  };

  useEffect(() => {
    mounted.current = true;
    void loadSession();
    return () => {
      mounted.current = false;
      generation.current++;
    };
  }, []);

  const persistPosition = (id: string, nextPosition: number, request: number): Promise<void> => {
    const previous = positionQueues.current.get(id) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(async () => {
      if (request !== generation.current || removed.current.has(id)
        || Math.abs((savedPositions.current.get(id) ?? -1) - nextPosition) < 0.01) return;
      try {
        const updated = await api.updateSong(id, { position: nextPosition });
        if (request !== generation.current || !mounted.current || removed.current.has(id)) return;
        savedPositions.current.set(id, updated.position);
        setSongs(previousSongs => previousSongs.map(song => song.id === id
          ? { ...song, position: updated.position, updatedAt: updated.updatedAt } : song));
        setMessage('Playback position saved.');
      } catch (cause) {
        if (request === generation.current && mounted.current && !removed.current.has(id)) handleFailure(cause);
      }
    });
    positionQueues.current.set(id, next);
    return next;
  };

  // Position updates are bounded: once after a paused seek, or every five seconds
  // during playback. Each song's requests are serialized to prevent stale writes.
  const pausedPosition = isPlaying ? null : position;
  useEffect(() => {
    if (!user || !currentSongId) return;
    const id = currentSongId;
    const request = generation.current;
    const save = () => void persistPosition(id, positions.current.get(id) ?? 0, request);
    if (isPlaying) {
      const interval = window.setInterval(save, 5000);
      return () => window.clearInterval(interval);
    }
    const timer = window.setTimeout(save, 500);
    return () => window.clearTimeout(timer);
  }, [user?.id, currentSongId, isPlaying, pausedPosition]);

  useEffect(() => {
    if (!user || !currentSongId) return;
    const id = currentSongId;
    const request = generation.current;
    const flush = () => void persistPosition(id, positions.current.get(id) ?? 0, request);
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [user?.id, currentSongId]);

  const authenticate = async (event: FormEvent) => {
    event.preventDefault();
    const request = ++generation.current;
    setPending('auth');
    setError(null);
    setMessage('');
    try {
      const account = await (authMode === 'register' ? api.register(username, password) : api.login(username, password));
      const library = await api.listSongs();
      if (!mounted.current || request !== generation.current) return;
      savedPositions.current.clear();
      library.forEach(song => savedPositions.current.set(song.id, song.position));
      setUser(account);
      setSongs(library);
      setPhase('online');
      setPassword('');
      setShowAuth(false);
      setMessage(authMode === 'register' ? 'Your private library is ready.' : 'Welcome back.');
      latest.current.onSessionChange(account);
    } catch (cause) {
      if (request === generation.current && mounted.current) {
        setError(cause instanceof Error ? cause.message : 'Sign in could not be completed.');
        setPassword('');
      }
    } finally {
      if (request === generation.current && mounted.current) setPending(null);
    }
  };

  const signOut = async () => {
    const request = generation.current;
    setPending('logout');
    setError(null);
    try {
      await latest.current.beforeSignOut?.();
      if (request !== generation.current) return;
      const id = latest.current.currentSongId;
      if (id) await persistPosition(id, positions.current.get(id) ?? 0, request);
      if (request !== generation.current) return;
      await api.logout();
      if (request === generation.current && mounted.current) endSession('Signed out. Local playback is still available.');
    } catch (cause) {
      if (request === generation.current && mounted.current) handleFailure(cause);
    } finally {
      if (request === generation.current && mounted.current) setPending(null);
    }
  };

  const saveCurrent = async () => {
    const sourceSong = latest.current.currentSong;
    if (!sourceSong || latest.current.currentSongId) return;
    const request = generation.current;
    setPending('save');
    setError(null);
    try {
      const saved = await api.saveSong(sourceSong);
      if (request !== generation.current || !mounted.current) return;
      savedPositions.current.set(saved.id, saved.position);
      setSongs(previous => [saved, ...previous]);
      setMessage('Library updated.');
      if (latest.current.currentSong === sourceSong) latest.current.onSave(saved);
    } catch (cause) {
      if (request === generation.current && mounted.current) handleFailure(cause);
    } finally {
      if (request === generation.current && mounted.current) setPending(null);
    }
  };

  const openSong = async (id: string) => {
    const request = generation.current;
    const before = latest.current.currentSong;
    setPending(id);
    setError(null);
    try {
      const oldId = latest.current.currentSongId;
      if (oldId && oldId !== id) await persistPosition(oldId, positions.current.get(oldId) ?? 0, request);
      const saved = await api.getSong(id);
      if (request !== generation.current || !mounted.current || latest.current.currentSong !== before) return;
      savedPositions.current.set(id, saved.position);
      latest.current.onOpen(saved);
      setMessage(`Opened ${saved.title}.`);
    } catch (cause) {
      if (request === generation.current && mounted.current) handleFailure(cause);
    } finally {
      if (request === generation.current && mounted.current) setPending(null);
    }
  };

  const renameSong = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const request = generation.current;
    setPending(editing.id);
    setError(null);
    try {
      const updated = await api.updateSong(editing.id, { title: editing.title.trim() });
      if (request !== generation.current || !mounted.current) return;
      setSongs(previous => previous.map(song => song.id === updated.id ? updated : song));
      setEditing(null);
      setMessage('Library updated.');
    } catch (cause) {
      if (request === generation.current && mounted.current) handleFailure(cause);
    } finally {
      if (request === generation.current && mounted.current) setPending(null);
    }
  };

  const deleteSong = async (id: string) => {
    const request = generation.current;
    setPending(id);
    setError(null);
    removed.current.add(id);
    try {
      await positionQueues.current.get(id);
      await api.deleteSong(id);
      if (request !== generation.current || !mounted.current) return;
      setSongs(previous => previous.filter(song => song.id !== id));
      savedPositions.current.delete(id);
      positions.current.delete(id);
      if (editing?.id === id) setEditing(null);
      latest.current.onRemove(id);
      setMessage('Removed from your library.');
    } catch (cause) {
      removed.current.delete(id);
      if (request === generation.current && mounted.current) handleFailure(cause);
    } finally {
      if (request === generation.current && mounted.current) setPending(null);
    }
  };

  return (
    <section id="library" className="library-panel" aria-label="My library">
      <div className="library-header">
        <div>
          <p className="eyebrow">Keep your music close</p>
          <h2>My library</h2>
        </div>
        {user && <div className="library-account"><span>Signed in as <strong>{user.username}</strong></span>
          <button className="text-button" type="button" onClick={signOut} disabled={Boolean(pending)}>Sign out</button>
        </div>}
      </div>

      {phase === 'loading' && <p className="library-muted" role="status">Checking your library…</p>}
      {phase === 'offline' && <div className="library-offline">
        <p className="library-muted">Library unavailable. You can still play local MIDI files.</p>
        <button className="text-button" type="button" onClick={loadSession}>Retry library</button>
      </div>}

      {phase === 'guest' && <>
        <div className="library-guest">
          <p>Save songs and pick up where you left off. Your library is private to your account.</p>
          <div className="library-auth-tabs" role="group" aria-label="Account options">
            <button className="button button-secondary" type="button" aria-pressed={showAuth && authMode === 'login'} onClick={() => { setShowAuth(true); setAuthMode('login'); setError(null); }} disabled={Boolean(pending)}>Sign in</button>
            <button className="button button-primary" type="button" aria-pressed={showAuth && authMode === 'register'} onClick={() => { setShowAuth(true); setAuthMode('register'); setError(null); }} disabled={Boolean(pending)}>Create account</button>
          </div>
        </div>
        {showAuth && <form className="library-auth-form" aria-label="Account" onSubmit={authenticate}>
          <label>Username<input name="username" value={username} onChange={event => setUsername(event.target.value)} minLength={3} maxLength={32} pattern="[A-Za-z0-9_.-]{3,32}" title="Use 3–32 letters, numbers, periods, underscores or hyphens." autoComplete="username" required disabled={Boolean(pending)} /></label>
          <label>Password<input name="password" type="password" value={password} onChange={event => setPassword(event.target.value)} minLength={12} maxLength={128} autoComplete={authMode === 'register' ? 'new-password' : 'current-password'} aria-describedby="library-password-hint" required disabled={Boolean(pending)} /></label>
          <button className="button button-primary" type="submit" disabled={Boolean(pending)}>{pending === 'auth' ? 'Please wait…' : authMode === 'register' ? 'Create account' : 'Sign in'}</button>
          <p id="library-password-hint" className="library-hint">Use 12–128 characters. You can always play local files without an account.</p>
        </form>}
      </>}

      {phase === 'online' && <>
        <div className="library-toolbar">
          <p className="library-muted">{songs.length} saved {songs.length === 1 ? 'song' : 'songs'} <span aria-hidden="true">·</span> Playback position is remembered.</p>
          <button className="button button-primary" type="button" onClick={saveCurrent} disabled={Boolean(pending) || !currentSong?.source || Boolean(currentSongId)}>
            {pending === 'save' ? 'Saving…' : currentSongId ? 'Saved to library' : 'Save to library'}
          </button>
        </div>
        {songs.length === 0 ? <p className="library-empty">Your library is ready for its first song. Open a MIDI or try the demo, then save it here.</p> :
          <ul className="library-songs">{songs.map(saved => <li className={`library-song${saved.id === currentSongId ? ' is-current' : ''}`} key={saved.id}>
            <div className="library-song-copy">
              <h3>{saved.title}</h3>
              <p>{saved.trackCount} {saved.trackCount === 1 ? 'track' : 'tracks'} <span aria-hidden="true">·</span> {formatTime(saved.duration)} <span aria-hidden="true">·</span> Resume at {formatTime(saved.position)}{saved.id === currentSongId && <span className="library-current">On piano roll</span>}</p>
            </div>
            <div className="library-song-actions">
              <button className="button button-secondary" type="button" aria-label={`Open ${saved.title}`} onClick={() => openSong(saved.id)} disabled={Boolean(pending)}>Open</button>
              <button className="text-button" type="button" aria-label={`Rename ${saved.title}`} onClick={() => { setEditing({ id: saved.id, original: saved.title, title: saved.title }); setError(null); }} disabled={Boolean(pending)}>Rename</button>
              <button className="text-button library-delete" type="button" aria-label={`Delete ${saved.title}`} onClick={() => deleteSong(saved.id)} disabled={Boolean(pending)}>Delete</button>
            </div>
            {editing?.id === saved.id && <form className="library-rename" onSubmit={renameSong}>
              <label className="visually-hidden" htmlFor={`rename-${saved.id}`}>New title for {editing.original}</label>
              <input id={`rename-${saved.id}`} value={editing.title} onChange={event => setEditing({ ...editing, title: event.target.value })} maxLength={120} required disabled={Boolean(pending)} autoFocus />
              <button className="button button-primary" type="submit" disabled={Boolean(pending) || !editing.title.trim()}>Save title</button>
              <button className="text-button" type="button" onClick={() => setEditing(null)} disabled={Boolean(pending)}>Cancel</button>
            </form>}
          </li>)}</ul>}
      </>}

      {error && <p className="library-error" role="alert">{error}</p>}
      <p className="library-feedback" role="status" aria-live="polite">{message}</p>
    </section>
  );
}
