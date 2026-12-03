export const FIRST_MIDI = 21;
export const LAST_MIDI = 108;
export const FALL_TIME = 2.5;

export function isBlackKey(midi: number): boolean {
  return [1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12);
}

export interface PianoKey {
  midi: number;
  black: boolean;
  /** Position and width measured in white-key units. */
  x: number;
  width: number;
  label: string;
}

function buildKeys(): PianoKey[] {
  let whiteIndex = 0;
  const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  return Array.from({ length: LAST_MIDI - FIRST_MIDI + 1 }, (_, index) => {
    const midi = FIRST_MIDI + index;
    const black = isBlackKey(midi);
    const key = {
      midi,
      black,
      x: black ? whiteIndex - 0.32 : whiteIndex,
      width: black ? 0.64 : 1,
      label: `${names[midi % 12]}${Math.floor(midi / 12) - 1}`,
    };
    if (!black) whiteIndex++;
    return key;
  });
}

export const PIANO_KEYS = buildKeys();
export const WHITE_KEY_COUNT = PIANO_KEYS.filter(key => !key.black).length;
