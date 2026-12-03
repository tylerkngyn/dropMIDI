# dropMIDI

An 88-key falling-note piano roll for exploring MIDI files. Import a file,
watch its notes reach the keyboard, and hear sampled piano playback.

![dropMIDI playing its included demo](docs/preview.png)

## Features

- Import `.mid` and `.midi` files with drag and drop or the file picker.
- Parse notes from multiple tracks in the browser, including MIDI tempo changes.
- Render an accurate A0–C8 keyboard, duration-scaled falling notes, and active-key highlights with HTML Canvas.
- Play sampled piano audio with MIDI velocity and independent overlapping voices.
- Pause, stop, seek, and replay using an audio-clock timeline.
- Try an included original two-track demo without finding a MIDI file first.
- Keep imported MIDI files on your device; there is no upload or account requirement.

## Run locally

Use Node.js 22.12 or newer (Node 22 is specified in `.nvmrc`).

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Choose a MIDI file or **Try the demo**,
wait for **Piano ready**, and press **Play**. Playback begins with a 2.5-second
visual lead-in. Seeking pauses playback; press Play to continue from that point.

## Build and validate

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

`npm run check` runs unit tests, the type-checked production build, and browser
tests together. `npm run preview` serves the production build locally.
The browser tests exercise MIDI import, real audio output, cancellation,
seeking, replay, error feedback, and the mobile layout against that build.
GitHub Actions runs these checks on pushes and pull requests.

For hosting under a subdirectory, build with `npm run build -- --base=/dropMIDI/`.
Samples, the demo, and the icon use Vite's configured base URL. Deploy `dist/`
to a static host; no backend is needed.

## How it works

React and TypeScript provide the interface; `@tonejs/midi` parses MIDI tracks
and tempo maps. Canvas draws the piano roll on animation frames. Tone.js
provides the audio context, sample loading, and scheduler clock; independent
Web Audio buffer sources schedule note starts and releases ahead of rendering.
The same audio clock supplies the visual timeline, and each note has its own
voice so overlapping notes of the same pitch remain independent.

Thirty piano recordings cover all 88 keys using nearest-sample pitch shifting.
Velocity changes gain; the recordings use a single sampled velocity layer.

## Scope

All imported tracks play as piano. Instrument changes, sustain pedal and other
MIDI controller events are not reproduced. Notes outside A0–C8 and notes with
no duration are skipped and reported. Files are limited to 20 MB.
Seeking into a held note resumes the corresponding point in its piano sample;
notes longer than the available recording naturally decay.

This version focuses on local MIDI visualization and playback. It does not
include editing, recording, live MIDI input, authentication, or saved libraries.

## Credits and license

Application code and the original **First light** demo: [MIT](LICENSE).
Piano recordings: **Salamander Grand Piano by Alexander Holm**, licensed under
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), distributed through
the Tone.js audio repository. [Sample attribution, source pin, and checksums](public/samples/README.md).
