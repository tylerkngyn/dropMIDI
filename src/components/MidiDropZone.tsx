import { useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { MAX_FILE_BYTES, parseMidi } from '../lib/midi';
import type { MidiSong } from '../lib/midi';

interface MidiDropZoneProps {
  onMidiParsed: (song: MidiSong) => void;
  disabled?: boolean;
}

export default function MidiDropZone({ onMidiParsed, disabled = false }: MidiDropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);
  const dragDepth = useRef(0);
  const [dragActive, setDragActive] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openFile = async (file: File) => {
    if (disabled) return;
    const request = ++requestRef.current;
    setError(null);
    if (!/\.(mid|midi)$/i.test(file.name)) {
      setIsReading(false);
      setError('Choose a MIDI file ending in .mid or .midi.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setIsReading(false);
      setError('Choose a MIDI file smaller than 20 MB.');
      return;
    }
    setIsReading(true);
    try {
      const buffer = await file.arrayBuffer();
      if (request !== requestRef.current) return;
      const song = parseMidi(buffer, file.name);
      if (request !== requestRef.current) return;
      onMidiParsed(song);
    } catch (cause) {
      if (request === requestRef.current) {
        setError(cause instanceof Error ? cause.message : 'This MIDI file could not be opened. Try another file.');
      }
    } finally {
      if (request === requestRef.current) setIsReading(false);
    }
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    // Reset so selecting the same file again still fires a change event.
    event.currentTarget.value = '';
    if (file) void openFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    const file = event.dataTransfer.files[0];
    if (file) void openFile(file);
  };

  return (
    <section className="import-section" aria-label="Import MIDI">
      <div
        className={`drop-zone${dragActive ? ' is-dragging' : ''}`}
        onDragEnter={event => {
          event.preventDefault();
          dragDepth.current++;
          if (!disabled) setDragActive(true);
        }}
        onDragOver={event => {
          event.preventDefault();
          event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
        }}
        onDragLeave={event => {
          event.preventDefault();
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragActive(false);
        }}
        onDrop={handleDrop}
      >
        <span className="import-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M12 16V4m-4 4 4-4 4 4M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <div className="import-copy">
          <p>{isReading ? 'Reading your MIDI…' : dragActive ? 'Drop your MIDI here' : 'Drop a MIDI file here'}</p>
          <span>.mid or .midi <span aria-hidden="true">·</span> Files stay on your device</span>
        </div>
        <button
          type="button"
          className="button button-secondary import-button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled || isReading}
        >
          Choose file
        </button>
        <input
          ref={inputRef}
          className="visually-hidden"
          type="file"
          accept=".mid,.midi,audio/midi,audio/x-midi"
          aria-label="Choose a MIDI file"
          tabIndex={-1}
          onChange={handleChange}
          disabled={disabled || isReading}
        />
      </div>
      <p className="import-feedback" role={error ? 'alert' : 'status'} aria-live="polite">
        {error || (isReading ? 'Parsing notes and tracks…' : '')}
      </p>
    </section>
  );
}
