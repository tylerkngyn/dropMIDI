import { memo, useEffect, useRef, useState } from 'react';
import type { MidiNote } from '../lib/midi';
import { FALL_TIME, PIANO_KEYS, WHITE_KEY_COUNT } from '../lib/piano';

interface PianoRollCanvasProps {
  notes: MidiNote[];
  currentTime: number;
  activeNotes: Set<number>;
  showKeyLabels?: boolean;
}

const keyByMidi = new Map(PIANO_KEYS.map(key => [key.midi, key]));
const whiteKeys = PIANO_KEYS.filter(key => !key.black);
const blackKeys = PIANO_KEYS.filter(key => key.black);

function PianoRollCanvas({ notes, currentTime, activeNotes, showKeyLabels = true }: PianoRollCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 1040, height: 480 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect();
      setSize({ width: Math.max(1, width), height: Math.max(1, height) });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    window.addEventListener('resize', resize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const { width, height } = size;
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const keyHeight = Math.min(100, height * 0.23);
    const keyboardTop = height - keyHeight;
    const unit = width / WHITE_KEY_COUNT;
    const pixelsPerSecond = keyboardTop / FALL_TIME;

    ctx.fillStyle = '#0b1424';
    ctx.fillRect(0, 0, width, height);

    // Octave guides share the exact geometry used by keys and falling notes.
    ctx.strokeStyle = '#1a283b';
    ctx.lineWidth = 1;
    for (const key of PIANO_KEYS) {
      if (key.midi % 12 !== 0) continue;
      const x = key.x * unit;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, keyboardTop);
      ctx.stroke();
    }

    for (let second = Math.ceil(currentTime); second <= currentTime + FALL_TIME; second++) {
      const y = keyboardTop - (second - currentTime) * pixelsPerSecond;
      ctx.strokeStyle = '#162337';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, keyboardTop);
    ctx.clip();

    for (const note of notes) {
      const key = keyByMidi.get(note.midi);
      if (!key) continue;
      const bottom = keyboardTop - (note.start - currentTime) * pixelsPerSecond;
      const noteHeight = Math.max(2, note.duration * pixelsPerSecond);
      const top = bottom - noteHeight;
      if (bottom < 0 || top > keyboardTop) continue;
      const inset = Math.min(1.2, unit * 0.08);
      const x = key.x * unit + inset;
      const noteWidth = Math.max(1, key.width * unit - inset * 2);
      const visibleTop = Math.max(-4, top);
      const visibleHeight = Math.min(keyboardTop + 4, bottom) - visibleTop;
      if (visibleHeight <= 0) continue;
      ctx.globalAlpha = 0.55 + note.velocity * 0.45;
      ctx.fillStyle = key.black ? '#6ca8ff' : '#5bd6c5';
      ctx.beginPath();
      ctx.roundRect(x, visibleTop, noteWidth, visibleHeight, Math.min(3, noteWidth / 3));
      ctx.fill();
    }
    ctx.restore();

    for (const key of whiteKeys) {
      const x = key.x * unit;
      ctx.fillStyle = activeNotes.has(key.midi) ? '#7ee2d2' : '#e7edf4';
      ctx.fillRect(x, keyboardTop, unit, keyHeight);
      ctx.strokeStyle = '#78889a';
      ctx.lineWidth = 0.7;
      ctx.strokeRect(x, keyboardTop, unit, keyHeight);
      if (showKeyLabels && unit >= 10 && (key.midi % 12 === 0 || key.midi === 21)) {
        ctx.fillStyle = activeNotes.has(key.midi) ? '#134c47' : '#64748b';
        ctx.font = `${Math.max(8, Math.min(10, unit * 0.55))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(key.label, x + unit / 2, height - 10);
      }
    }

    for (const key of blackKeys) {
      const x = key.x * unit;
      ctx.fillStyle = activeNotes.has(key.midi) ? '#528ee8' : '#142033';
      ctx.fillRect(x, keyboardTop, key.width * unit, keyHeight * 0.63);
      ctx.strokeStyle = '#0a1120';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, keyboardTop, key.width * unit, keyHeight * 0.63);
    }

    ctx.fillStyle = '#68d8c7';
    ctx.fillRect(0, keyboardTop - 2, width, 2);
  }, [notes, currentTime, activeNotes, size, showKeyLabels]);

  return (
    <figure className="piano-roll">
      <div className="piano-roll-surface">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="88-key piano roll. Notes fall toward the keyboard and active keys light up during playback."
        >
          Your browser needs Canvas support to display the piano roll.
        </canvas>
        {notes.length === 0 && (
          <div className="piano-roll-empty" aria-hidden="true">
            <span className="empty-note">♪</span>
            <p>Your music, in motion.</p>
            <span>Open a MIDI file to see the notes here.</span>
          </div>
        )}
      </div>
      <figcaption>
        <span>88 keys <span aria-hidden="true">·</span> A0–C8</span>
        <span className="roll-legend"><i /> Falling notes <span aria-hidden="true">·</span> Piano playback</span>
      </figcaption>
    </figure>
  );
}

export default memo(PianoRollCanvas);
