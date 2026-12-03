import { useEffect, useMemo, useRef, useState } from 'react';
import MidiDropZone from './components/MidiDropZone';
import PianoRollCanvas from './components/PianoRollCanvas';
import PlaybackControls from './components/PlaybackControls';
import LibraryPanel from './components/LibraryPanel';
import PlaybackPreferences from './components/PlaybackPreferences';
import type { SavedSong, User } from './lib/api';
import { usePreferences } from './lib/usePreferences';
import { parseMidi, type MidiSong } from './lib/midi';
import { PianoPlayback } from './lib/playback';
import { FALL_TIME } from './lib/piano';

export default function App() {
  const [song, setSong] = useState<MidiSong | null>(null);
  const [currentSongId, setCurrentSongId] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const { preferences, change: changePreferences, status: preferenceStatus, error: preferenceError, flush: flushPreferences } = usePreferences(user);
  const [position, setPosition] = useState(-FALL_TIME);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [sampleStatus, setSampleStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [demoLoading, setDemoLoading] = useState(false);
  const playerRef = useRef<PianoPlayback | null>(null);
  const accountRef = useRef<string | null>(null);
  const commandRef = useRef(0);
  const demoRequestRef = useRef(0);

  useEffect(() => {
    const player = new PianoPlayback({
      onReady: () => setSampleStatus('ready'),
      onError: (failure) => {
        setSampleStatus('error');
        setSampleError(failure.message);
      },
    });
    playerRef.current = player;
    return () => {
      commandRef.current++;
      demoRequestRef.current++;
      player.dispose();
    };
  }, []);

  useEffect(() => { playerRef.current?.setVolume(preferences.volume); }, [preferences.volume]);
  useEffect(() => {
    const nextAccount = user?.id ?? null;
    // Account-owned music should not remain open for the next person signing in.
    // Unsaved local imports can continue playing without an account.
    if (accountRef.current && accountRef.current !== nextAccount && currentSongId) {
      commandRef.current++;
      demoRequestRef.current++;
      playerRef.current?.stop();
      setSong(null);
      setPosition(-FALL_TIME);
      setIsPlaying(false);
      setIsStarting(false);
      setDemoLoading(false);
    }
    accountRef.current = nextAccount;
    setCurrentSongId(null);
  }, [user?.id]);

  useEffect(() => {
    if (!isPlaying) return;
    let frame: number;
    const draw = () => {
      const player = playerRef.current;
      if (!player) return;
      setPosition(player.position);
      if (!player.playing) {
        setIsPlaying(false);
        return;
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying]);

  const activeNotes = useMemo(() => new Set(
    isPlaying && song ? song.notes.filter(note =>
      position >= note.start && position < note.start + note.duration,
    ).map(note => note.midi) : [],
  ), [isPlaying, song, position]);

  const handleImport = (nextSong: MidiSong) => {
    commandRef.current++;
    demoRequestRef.current++;
    playerRef.current?.stop();
    setSong(nextSong);
    setCurrentSongId(null);
    setPosition(-FALL_TIME);
    setIsPlaying(false);
    setIsStarting(false);
    setDemoLoading(false);
    setError(null);
  };

  const openSavedSong = (saved: SavedSong) => {
    handleImport({
      name: saved.title,
      notes: saved.notes,
      duration: saved.duration,
      trackCount: saved.trackCount,
      omittedNotes: saved.omittedNotes,
    });
    setCurrentSongId(saved.id);
    const resumeAt = Math.min(saved.duration, Math.max(0, saved.position));
    if (resumeAt > 0) {
      playerRef.current?.seek(resumeAt);
      setPosition(resumeAt);
    }
  };

  const playPause = async () => {
    const player = playerRef.current;
    if (!player || !song || sampleStatus !== 'ready') return;
    const command = ++commandRef.current;
    if (isPlaying) {
      setPosition(player.pause());
      setIsPlaying(false);
      return;
    }
    setError(null);
    setIsStarting(true);
    try {
      await player.play(song, position >= song.duration ? -FALL_TIME : position);
      if (command !== commandRef.current) return;
      setPosition(player.position);
      setIsPlaying(player.playing);
    } catch (failure) {
      if (command === commandRef.current) {
        setError(failure instanceof Error ? failure.message : 'Audio could not start. Try Play again.');
      }
    } finally {
      if (command === commandRef.current) setIsStarting(false);
    }
  };

  const stop = () => {
    commandRef.current++;
    playerRef.current?.stop();
    setPosition(-FALL_TIME);
    setIsPlaying(false);
    setIsStarting(false);
  };

  const seek = (time: number) => {
    commandRef.current++;
    const next = Math.max(0, Math.min(time, song?.duration ?? 0));
    playerRef.current?.seek(next);
    setPosition(next);
    setIsPlaying(false);
    setIsStarting(false);
  };

  const loadDemo = async () => {
    const request = ++demoRequestRef.current;
    setDemoLoading(true);
    setError(null);
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}demo.mid`);
      if (!response.ok) throw new Error('The demo could not be loaded. Try importing your own MIDI.');
      const demo = parseMidi(await response.arrayBuffer(), 'First light · demo.mid');
      if (request === demoRequestRef.current) handleImport(demo);
    } catch (failure) {
      if (request === demoRequestRef.current) {
        setError(failure instanceof Error ? failure.message : 'The demo could not be loaded.');
      }
    } finally {
      if (request === demoRequestRef.current) setDemoLoading(false);
    }
  };

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">A little closer to the music</p>
          <h1>drop<span>MIDI</span></h1>
          <p className="intro">Drop a MIDI. See every note. Hear it unfold.</p>
        </div>
        <div className="header-tools">
          <div className="status" data-state={sampleStatus} role="status">
            <span aria-hidden="true" />
            {sampleStatus === 'ready' ? 'Piano ready' : sampleStatus === 'loading' ? 'Loading piano…' : 'Piano unavailable'}
          </div>
          <a className="text-button library-jump" href="#library">My library ↓</a>
        </div>
      </header>

      <MidiDropZone onMidiParsed={handleImport} />
      <div className="demo-row">
        <span>No MIDI handy?</span>
        <button className="text-button" onClick={loadDemo} disabled={demoLoading}>
          {demoLoading ? 'Loading demo…' : 'Try the demo'} <span aria-hidden="true">↗</span>
        </button>
      </div>

      {(sampleError || error) && <p className="error-message" role="alert">{sampleError || error}</p>}

      <section className="workspace" aria-label="MIDI piano visualizer">
        <div className="song-summary">
          <div>
            <p className="eyebrow">{song ? 'On the piano roll' : 'Your stage is ready'}</p>
            <h2 className="song-title">{song?.name ?? 'A new perspective on every note.'}</h2>
          </div>
          <p className="song-meta">{song
            ? `${song.trackCount} ${song.trackCount === 1 ? 'track' : 'tracks'} · ${song.notes.length.toLocaleString()} notes`
            : '88 keys · A0–C8'}</p>
        </div>
        <PianoRollCanvas notes={song?.notes ?? []} currentTime={position} activeNotes={activeNotes} showKeyLabels={preferences.showKeyLabels} />
        <PlaybackControls
          isPlaying={isPlaying}
          onPlayPause={playPause}
          onStop={stop}
          onSeek={seek}
          currentTime={Math.max(0, position)}
          duration={song?.duration ?? 0}
          isLoaded={Boolean(song && sampleStatus === 'ready' && !isStarting)}
        />
        <PlaybackPreferences preferences={preferences} onChange={changePreferences} status={preferenceStatus} error={preferenceError} />
      </section>

      {Boolean(song?.omittedNotes) && <p className="range-notice" role="status">
        Skipped {song!.omittedNotes} {song!.omittedNotes === 1 ? 'note' : 'notes'} outside A0–C8 or with no duration.
      </p>}

      <LibraryPanel currentSong={song} currentSongId={currentSongId}
        position={Math.max(0, position)} isPlaying={isPlaying}
        onOpen={openSavedSong} onSave={saved => setCurrentSongId(saved.id)}
        onRemove={id => { if (id === currentSongId) setCurrentSongId(null); }}
        onSessionChange={setUser} beforeSignOut={flushPreferences} />

      <footer className="app-footer">
        <p>Play locally, or choose Save to add a song to your private library. All tracks play as piano.</p>
        <p>Piano samples: <a href={`${import.meta.env.BASE_URL}samples/README.md`}>Alexander Holm · CC BY 3.0</a></p>
      </footer>
    </main>
  );
}
