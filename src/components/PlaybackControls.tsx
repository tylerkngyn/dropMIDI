interface PlaybackControlsProps {
  isPlaying: boolean;
  onPlayPause: () => void;
  onStop: () => void;
  onSeek: (time: number) => void;
  currentTime: number;
  duration: number;
  isLoaded: boolean;
}

export function formatTime(time: number): string {
  const seconds = Math.floor(Math.max(0, Number.isFinite(time) ? time : 0));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function PlaybackControls({
  isPlaying, onPlayPause, onStop, onSeek, currentTime, duration, isLoaded,
}: PlaybackControlsProps) {
  const position = Math.min(duration, Math.max(0, currentTime));
  const progress = duration > 0 ? position / duration * 100 : 0;

  return (
    <section className="playback-controls" aria-label="Playback controls">
      <div className="transport-buttons">
        <button className="button button-primary play-button" type="button" onClick={onPlayPause} disabled={!isLoaded}>
          <svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
            {isPlaying ? <path d="M4 3h3v10H4zm5 0h3v10H9z" /> : <path d="m5 2 9 6-9 6z" />}
          </svg>
          {isPlaying ? 'Pause' : 'Play'}
        </button>
        <button className="button button-secondary stop-button" type="button" onClick={onStop} disabled={!isLoaded}>
          <svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><rect x="4" y="4" width="8" height="8" rx="1" /></svg>
          Stop
        </button>
      </div>
      <div className="timeline">
        <label htmlFor="playback-position" className="visually-hidden">Playback position</label>
        <span className="time-display" aria-hidden="true">{formatTime(position)}</span>
        <input
          id="playback-position"
          className="timeline-slider"
          type="range"
          min={0}
          max={duration || 1}
          step={0.01}
          value={position}
          onChange={event => onSeek(Number(event.currentTarget.value))}
          disabled={!isLoaded}
          aria-valuetext={`${formatTime(position)} of ${formatTime(duration)}`}
          style={{ background: `linear-gradient(to right, #5bd6c5 ${progress}%, #2a3850 ${progress}%)` }}
        />
        <span className="time-display" aria-hidden="true">{formatTime(duration)}</span>
      </div>
    </section>
  );
}
