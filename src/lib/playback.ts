import * as Tone from 'tone';
import type { MidiNote, MidiSong } from './midi';
import { SAMPLE_BASE_URL, SAMPLE_URLS } from './samples';

interface PlaybackCallbacks {
  onReady?: () => void;
  onError?: (error: Error) => void;
}

const SCHEDULE_AHEAD = 0.15;
const SCHEDULER_INTERVAL = 0.025;
const START_DELAY = 0.03;

/**
 * Schedules independent piano voices against the audio clock. Drawing can read
 * position without deciding when notes sound. Each voice owns its release, so
 * overlapping notes with the same pitch do not cut one another off.
 */
export class PianoPlayback {
  private readonly output: Tone.Gain;
  private readonly buffers: Tone.ToneAudioBuffers;
  private readonly samplePitches: number[];
  private readonly readyPromise: Promise<void>;
  private readonly voices = new Map<AudioBufferSourceNode, GainNode>();
  private song: MidiSong | null = null;
  private offset = 0;
  private anchorAudioTime = 0;
  private nextNote = 0;
  private timer: number | null = null;
  private isPlaying = false;
  private disposed = false;
  private command = 0;

  constructor({ onReady, onError }: PlaybackCallbacks = {}) {
    this.output = new Tone.Gain(0.65).toDestination();
    this.samplePitches = Object.keys(SAMPLE_URLS).map(Number).sort((a, b) => a - b);
    let resolveReady!: () => void;
    let rejectReady!: (error: Error) => void;
    this.readyPromise = new Promise<void>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    this.buffers = new Tone.ToneAudioBuffers({
      urls: SAMPLE_URLS,
      baseUrl: SAMPLE_BASE_URL,
      onload: () => {
        resolveReady();
        if (!this.disposed) onReady?.();
      },
      onerror: () => {
        const error = new Error('Piano samples could not be loaded. Please reload and try again.');
        rejectReady(error);
        if (!this.disposed) onError?.(error);
      },
    });
    // A loading error may arrive before the user presses Play.
    void this.readyPromise.catch(() => undefined);
  }

  get position(): number {
    if (!this.isPlaying) return this.offset;
    const elapsed = Math.max(0, Tone.immediate() - this.anchorAudioTime);
    return Math.min(this.song?.duration ?? 0, this.offset + elapsed);
  }

  get playing(): boolean {
    return this.isPlaying;
  }

  setVolume(volume: number): void {
    const level = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1;
    this.output.gain.rampTo(level * 0.65, 0.02);
  }

  async play(song: MidiSong, position = 0): Promise<void> {
    if (this.disposed) return;
    this.halt();
    const command = ++this.command;
    // Start must run directly from the user's gesture before waiting for assets.
    await Tone.start();
    await this.readyPromise;
    if (this.disposed || command !== this.command) return;

    this.song = song;
    this.offset = Number.isFinite(position) ? Math.min(position, song.duration) : 0;
    if (this.offset >= song.duration) this.offset = 0;
    this.anchorAudioTime = Tone.immediate() + START_DELAY;
    this.nextNote = 0;
    this.isPlaying = true;
    this.tick();
  }

  pause(): number {
    this.offset = this.position;
    this.command++;
    this.halt();
    return this.offset;
  }

  stop(): void {
    this.pause();
    this.offset = 0;
  }

  /** Seeking always leaves playback paused, including keyboard and touch seeks. */
  seek(position: number): void {
    this.pause();
    this.offset = Math.max(0, Number.isFinite(position) ? position : 0);
  }

  dispose(): void {
    if (this.disposed) return;
    this.pause();
    this.disposed = true;
    this.buffers.dispose();
    this.output.dispose();
  }

  private halt(): void {
    this.isPlaying = false;
    if (this.timer !== null) {
      Tone.getContext().clearTimeout(this.timer);
      this.timer = null;
    }
    // Native stop cancels future starts too. Disconnect synchronously so no
    // voice can sound after Pause, Stop, seeking, or replacing the MIDI file.
    for (const [source, gain] of this.voices) {
      source.onended = null;
      source.stop();
      source.disconnect();
      gain.disconnect();
    }
    this.voices.clear();
  }

  private tick = (): void => {
    if (!this.isPlaying || !this.song || this.disposed) return;
    const now = Tone.immediate();
    const position = this.position;
    if (position >= this.song.duration) {
      this.offset = this.song.duration;
      this.halt();
      return;
    }

    const horizon = this.offset + (now + SCHEDULE_AHEAD - this.anchorAudioTime);
    while (this.nextNote < this.song.notes.length) {
      const note = this.song.notes[this.nextNote];
      if (note.start > horizon) break;
      this.nextNote++;
      const end = note.start + note.duration;
      if (end <= position || note.velocity <= 0) continue;
      this.scheduleNote(note, now);
    }
    this.timer = Tone.getContext().setTimeout(this.tick, SCHEDULER_INTERVAL);
  };

  private scheduleNote(note: MidiNote, now: number): void {
    const samplePitch = this.samplePitches.reduce((closest, pitch) =>
      Math.abs(pitch - note.midi) < Math.abs(closest - note.midi) ? pitch : closest,
    );
    const playbackRate = 2 ** ((note.midi - samplePitch) / 12);
    const startsAt = this.anchorAudioTime + note.start - this.offset;
    const endsAt = startsAt + note.duration;
    const when = Math.max(now, startsAt, this.anchorAudioTime);
    const sampleOffset = Math.max(0, when - startsAt) * playbackRate;
    const buffer = this.buffers.get(samplePitch);
    if (sampleOffset >= buffer.duration || endsAt <= when) return;

    const context = Tone.getContext();
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer.get()!;
    source.playbackRate.value = playbackRate;
    source.connect(gain);
    gain.connect(this.output.input);
    const attack = Math.min(0.003, (endsAt - when) / 2);
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(note.velocity, when + attack);
    gain.gain.setValueAtTime(note.velocity, endsAt);
    gain.gain.linearRampToValueAtTime(0, endsAt + 0.035);
    source.onended = () => {
      this.voices.delete(source);
      source.disconnect();
      gain.disconnect();
    };
    source.start(when, sampleOffset);
    source.stop(endsAt + 0.035);
    this.voices.set(source, gain);
  }
}
