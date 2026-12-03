import { describe, expect, it } from 'vitest';
import { FIRST_MIDI, LAST_MIDI, PIANO_KEYS, WHITE_KEY_COUNT, isBlackKey } from './piano';

describe('88-key piano geometry', () => {
  it('spans A0 through C8 with 52 white keys and 36 black keys', () => {
    expect(PIANO_KEYS).toHaveLength(88);
    expect(PIANO_KEYS[0]).toMatchObject({ midi: FIRST_MIDI, label: 'A0', x: 0, black: false });
    expect(PIANO_KEYS.at(-1)).toMatchObject({ midi: LAST_MIDI, label: 'C8', x: 51, black: false });
    expect(WHITE_KEY_COUNT).toBe(52);
    expect(PIANO_KEYS.filter(key => key.black)).toHaveLength(36);
  });

  it('classifies pitch classes without shifting by the keyboard starting note', () => {
    for (let octave = 1; octave <= 7; octave++) {
      expect(isBlackKey((octave + 1) * 12)).toBe(false); // C
      expect(isBlackKey((octave + 1) * 12 + 1)).toBe(true); // C sharp
      expect(isBlackKey((octave + 1) * 12 + 4)).toBe(false); // E
      expect(isBlackKey((octave + 1) * 12 + 5)).toBe(false); // F
    }
  });

  it('places every black key across its neighboring white-key boundary', () => {
    for (let index = 1; index < PIANO_KEYS.length - 1; index++) {
      const key = PIANO_KEYS[index];
      if (!key.black) continue;
      const previous = PIANO_KEYS[index - 1];
      const next = PIANO_KEYS[index + 1];
      expect(previous.black).toBe(false);
      expect(next.black).toBe(false);
      expect(key.x + key.width / 2).toBeCloseTo(next.x);
      expect(key.x).toBeGreaterThan(previous.x);
      expect(key.x + key.width).toBeLessThan(next.x + next.width);
    }
  });
});
