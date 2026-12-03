import { describe, expect, it } from 'vitest';
import { Midi } from '@tonejs/midi';
import { MAX_FILE_BYTES, parseMidi } from './midi';

const bufferFor = (midi: Midi) => Uint8Array.from(midi.toArray()).buffer;

describe('MIDI import', () => {
  it('retains timing, velocity and identity across tracks without artificial padding', () => {
    const midi = new Midi();
    midi.addTrack().addNote({ midi: 64, time: 1, duration: 0.5, velocity: 0.8 });
    midi.addTrack().addNote({ midi: 60, time: 0, duration: 2, velocity: 0.4 });
    const song = parseMidi(bufferFor(midi), 'two-tracks.mid');
    expect(song.name).toBe('two-tracks.mid');
    expect(song.trackCount).toBe(2);
    expect(song.duration).toBeCloseTo(2);
    expect(song.notes.map(note => note.midi)).toEqual([60, 64]);
    expect(song.notes[0].start).toBe(0);
    expect(song.notes[0].velocity).toBeCloseTo(0.4, 1);
    expect(new Set(song.notes.map(note => note.id)).size).toBe(2);
  });

  it('honors tempo changes when converting ticks into seconds', () => {
    const midi = new Midi();
    midi.header.tempos = [{ ticks: 0, bpm: 120 }, { ticks: 480, bpm: 60 }];
    midi.header.update();
    midi.addTrack().addNote({ midi: 60, ticks: 0, durationTicks: 960 });
    const song = parseMidi(bufferFor(midi), 'tempo.mid');
    expect(song.notes[0].duration).toBeCloseTo(1.5);
  });

  it('keeps same-pitch overlaps and reports notes outside the 88-key range', () => {
    const midi = new Midi();
    midi.addTrack().addNote({ midi: 60, time: 0, duration: 2 });
    midi.addTrack().addNote({ midi: 60, time: 0.5, duration: 1 });
    midi.addTrack().addNote({ midi: 12, time: 0, duration: 1 });
    const song = parseMidi(bufferFor(midi), 'overlap.midi');
    expect(song.notes).toHaveLength(2);
    expect(song.trackCount).toBe(2);
    expect(song.omittedNotes).toBe(1);
  });

  it('rejects malformed, empty, and oversized files with actionable errors', () => {
    expect(() => parseMidi(new ArrayBuffer(0), 'bad.mid')).toThrow('not a valid MIDI');
    expect(() => parseMidi(bufferFor(new Midi()), 'empty.mid')).toThrow('No playable piano notes');
    expect(() => parseMidi(new ArrayBuffer(MAX_FILE_BYTES + 1), 'large.mid')).toThrow('smaller than 20 MB');
  });
});
