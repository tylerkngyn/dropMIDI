import { Midi } from '@tonejs/midi';

export interface MidiNote {
  id: string;
  midi: number;
  start: number;
  duration: number;
  velocity: number;
  track: number;
}

export interface MidiSong {
  name: string;
  notes: MidiNote[];
  duration: number;
  trackCount: number;
  omittedNotes: number;
  /** Original bytes are sent only when the user explicitly saves to their library. */
  source?: ArrayBuffer;
}

export const MAX_FILE_BYTES = 20 * 1024 * 1024;

/** Convert MIDI tempo changes to seconds, retaining piano-range notes across tracks. */
export function parseMidi(buffer: ArrayBuffer, name: string): MidiSong {
  if (buffer.byteLength > MAX_FILE_BYTES) {
    throw new Error('Choose a MIDI file smaller than 20 MB.');
  }
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 14 || String.fromCharCode(...bytes.slice(0, 4)) !== 'MThd') {
    throw new Error('This file is not a valid MIDI file. Choose a .mid or .midi file.');
  }
  let parsed: Midi;
  try {
    parsed = new Midi(buffer);
  } catch {
    throw new Error('This MIDI file could not be read. Try another file.');
  }

  const notes: MidiNote[] = [];
  const tracks = new Set<number>();
  let omittedNotes = 0;
  parsed.tracks.forEach((track, trackIndex) => {
    track.notes.forEach((note, noteIndex) => {
      if (note.midi < 21 || note.midi > 108 || !Number.isFinite(note.time)
        || !Number.isFinite(note.duration) || note.duration <= 0 || note.time < 0) {
        omittedNotes++;
        return;
      }
      notes.push({
        id: `${trackIndex}:${noteIndex}`,
        midi: note.midi,
        start: note.time,
        duration: note.duration,
        velocity: Math.max(0, Math.min(1, note.velocity)),
        track: trackIndex,
      });
      tracks.add(trackIndex);
    });
  });
  if (!notes.length) {
    throw new Error('No playable piano notes were found. Choose a MIDI with notes between A0 and C8.');
  }
  notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
  return {
    name,
    notes,
    duration: notes.reduce((end, note) => Math.max(end, note.start + note.duration), 0),
    trackCount: tracks.size,
    omittedNotes,
    source: buffer,
  };
}
