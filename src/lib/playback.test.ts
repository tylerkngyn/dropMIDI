import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MidiNote, MidiSong } from './midi';

const audio = vi.hoisted(() => ({
  time: 10,
  loadFailure: false,
  nextTimer: 0,
  timers: new Map<number, { at: number; callback: () => void }>(),
  sources: [] as Array<{
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    playbackRate: { value: number };
    onended: (() => void) | null;
  }>,
  gains: [] as Array<{
    gain: { setValueAtTime: ReturnType<typeof vi.fn>; linearRampToValueAtTime: ReturnType<typeof vi.fn> };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }>,
}));

vi.mock('tone', () => ({
  Gain: class {
    input = {};
    gain = { rampTo: vi.fn() };
    toDestination() { return this; }
    dispose() {}
  },
  ToneAudioBuffers: class {
    constructor({ onload, onerror }: { onload: () => void; onerror: (error: Error) => void }) {
      queueMicrotask(() => audio.loadFailure ? onerror(new Error('network failure')) : onload());
    }
    get() { return { duration: 20, get: () => ({}) }; }
    dispose() {}
  },
  start: vi.fn(async () => undefined),
  immediate: () => audio.time,
  getContext: () => ({
    createBufferSource: () => {
      const source = {
        start: vi.fn(), stop: vi.fn(), connect: vi.fn(), disconnect: vi.fn(),
        playbackRate: { value: 1 }, onended: null,
      };
      audio.sources.push(source);
      return source;
    },
    createGain: () => {
      const gain = {
        gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
        connect: vi.fn(), disconnect: vi.fn(),
      };
      audio.gains.push(gain);
      return gain;
    },
    setTimeout: (callback: () => void, interval: number) => {
      const id = ++audio.nextTimer;
      audio.timers.set(id, { callback, at: audio.time + interval });
      return id;
    },
    clearTimeout: (id: number) => audio.timers.delete(id),
  }),
}));

import { PianoPlayback } from './playback';

function note(overrides: Partial<MidiNote> = {}): MidiNote {
  return { id: 'note', midi: 60, start: 0, duration: 1, velocity: 0.8, track: 0, ...overrides };
}

function song(notes: MidiNote[], duration = 2): MidiSong {
  return { name: 'test.mid', notes, duration, trackCount: 1, omittedNotes: 0 };
}

function advanceTo(time: number) {
  audio.time = time;
  for (const [id, timer] of [...audio.timers]) {
    if (timer.at <= time) {
      audio.timers.delete(id);
      timer.callback();
    }
  }
}

beforeEach(() => {
  audio.time = 10;
  audio.loadFailure = false;
  audio.nextTimer = 0;
  audio.timers.clear();
  audio.sources.length = 0;
  audio.gains.length = 0;
});

describe('PianoPlayback', () => {
  it('schedules short, overlapping same-pitch notes as independent audio voices', async () => {
    const player = new PianoPlayback();
    await player.play(song([
      note({ duration: 0.01, velocity: 0.25 }),
      note({ id: 'overlap', start: 0.005, duration: 0.01 }),
    ]), 0);
    expect(audio.sources).toHaveLength(2);
    expect(audio.sources[0].start).toHaveBeenCalledWith(10.03, 0);
    expect(audio.sources[1].start.mock.calls[0][0]).toBeCloseTo(10.035);
    expect(audio.gains[0].gain.linearRampToValueAtTime.mock.calls[0][0]).toBe(0.25);
    player.dispose();
  });

  it('cancels audible and future voices synchronously on pause', async () => {
    const player = new PianoPlayback();
    await player.play(song([note(), note({ id: 'future', start: 0.1 })]), 0);
    player.pause();
    expect(player.playing).toBe(false);
    expect(audio.timers.size).toBe(0);
    for (const source of audio.sources) {
      expect(source.stop).toHaveBeenLastCalledWith();
      expect(source.disconnect).toHaveBeenCalled();
      expect(source.onended).toBeNull();
    }
    player.dispose();
  });

  it('derives position from the audio clock and freezes it while paused', async () => {
    const player = new PianoPlayback();
    await player.play(song([note()]), 0);
    audio.time = 10.78;
    expect(player.position).toBeCloseTo(0.75);
    expect(player.pause()).toBeCloseTo(0.75);
    audio.time = 15;
    expect(player.position).toBeCloseTo(0.75);
    player.dispose();
  });

  it('restores held notes at their sample offset when resuming or seeking', async () => {
    const player = new PianoPlayback();
    await player.play(song([note({ midi: 61, duration: 4 })], 4), 1.5);
    expect(audio.sources).toHaveLength(1);
    const rate = 2 ** (1 / 12);
    expect(audio.sources[0].playbackRate.value).toBeCloseTo(rate);
    expect(audio.sources[0].start.mock.calls[0][0]).toBeCloseTo(10.03);
    expect(audio.sources[0].start.mock.calls[0][1]).toBeCloseTo(1.5 * rate);
    player.seek(0.75);
    expect(player.playing).toBe(false);
    expect(player.position).toBe(0.75);
    player.dispose();
  });

  it('supports a visual pre-roll without changing the MIDI note times', async () => {
    const player = new PianoPlayback();
    await player.play(song([note()]), -2.5);
    expect(player.position).toBe(-2.5);
    expect(audio.sources).toHaveLength(0);
    advanceTo(12.4);
    expect(audio.sources).toHaveLength(1);
    expect(audio.sources[0].start.mock.calls[0][0]).toBeCloseTo(12.53);
    player.dispose();
  });

  it('finishes at the song duration and can play again from the beginning', async () => {
    const player = new PianoPlayback();
    const midi = song([note()], 1);
    await player.play(midi, 0);
    advanceTo(11.1);
    expect(player.playing).toBe(false);
    expect(player.position).toBe(1);
    await player.play(midi, player.position);
    expect(player.playing).toBe(true);
    expect(player.position).toBe(0);
    player.stop();
    expect(player.position).toBe(0);
    player.dispose();
  });

  it('ignores an in-flight Play request after Stop or disposal', async () => {
    const player = new PianoPlayback();
    const pendingPlay = player.play(song([note()]), 0);
    player.stop();
    await pendingPlay;
    expect(player.playing).toBe(false);
    expect(audio.sources).toHaveLength(0);
    player.dispose();
    await player.play(song([note()]), 0);
    expect(player.playing).toBe(false);
  });

  it('reports a sample loading error and rejects Play with useful feedback', async () => {
    audio.loadFailure = true;
    const onError = vi.fn();
    const player = new PianoPlayback({ onError });
    await expect(player.play(song([note()]), 0)).rejects.toThrow('Piano samples could not be loaded');
    expect(onError).toHaveBeenCalledOnce();
    expect(player.playing).toBe(false);
    player.dispose();
  });

  it('settles pending Play safely when disposed before samples finish loading', async () => {
    const onReady = vi.fn();
    const player = new PianoPlayback({ onReady });
    const pendingPlay = player.play(song([note()]), 0);
    player.dispose();
    await pendingPlay;
    expect(onReady).not.toHaveBeenCalled();
    expect(player.playing).toBe(false);
    expect(audio.sources).toHaveLength(0);
  });

});
