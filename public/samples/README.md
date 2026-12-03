# Piano sample attribution

These MP3 recordings are from **Salamander Grand Piano**, created by
**Alexander Holm**, recording a Yamaha C5 grand piano. They are licensed under
[Creative Commons Attribution 3.0 Unported (CC BY 3.0)](https://creativecommons.org/licenses/by/3.0/).
The complete license is included in [CC-BY-3.0.txt](CC-BY-3.0.txt), and the
upstream author's documentation is preserved in [UPSTREAM-README.txt](UPSTREAM-README.txt).

## Source and changes

The 30 MP3 files are copied byte for byte from the
[Tone.js audio repository](https://github.com/Tonejs/audio/tree/efd8296360f9526e379bfbe5c1698ff54d6a1d34/salamander),
commit `efd8296360f9526e379bfbe5c1698ff54d6a1d34`.
They have not been re-encoded, trimmed, or otherwise modified by dropMIDI.
The source files are already MP3 conversions of the original piano recordings.

The application changes playback rate at runtime to cover pitches between the
sampled notes and scales playback gain using MIDI note velocity. These 30 files
represent one sampled velocity layer; gain changes do not provide the original
instrument's multiple velocity layers. No affiliation with or endorsement by
Alexander Holm or Tone.js is implied.

[manifest.json](manifest.json) records each source URL, Git blob SHA-1, byte count,
and SHA-256 checksum. Each file was verified against the source repository's Git
blob before inclusion.

These recordings have their own license, independent of the application code.
Keep this attribution and license with redistributed copies of the recordings.
