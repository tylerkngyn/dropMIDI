from io import BytesIO
import math
from pathlib import PurePosixPath
import warnings

import pretty_midi

MAX_FILE_BYTES = 20 * 1024 * 1024


def safe_file_name(name: str | None) -> str:
    name = PurePosixPath((name or "song.mid").replace("\\", "/")).name
    name = "".join(char for char in name if char.isprintable()).strip()[:255]
    return name or "song.mid"


def parse_midi(data: bytes) -> dict:
    if len(data) > MAX_FILE_BYTES:
        raise ValueError("Choose a MIDI file smaller than 20 MB.")
    if len(data) < 14 or data[:4] != b"MThd":
        raise ValueError("This file is not a valid MIDI file.")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            midi = pretty_midi.PrettyMIDI(BytesIO(data))
    except Exception as failure:
        raise ValueError("This MIDI file could not be read. Try another file.") from failure

    tracks = []
    omitted = 0
    for index, instrument in enumerate(midi.instruments):
        notes = []
        for note_index, note in enumerate(instrument.notes):
            duration = note.end - note.start
            if not (21 <= note.pitch <= 108) or not math.isfinite(note.start) or not math.isfinite(duration) or duration <= 0 or note.start < 0:
                omitted += 1
                continue
            notes.append({
                "id": f"{index}:{note_index}", "midi": int(note.pitch),
                "start": float(note.start), "duration": float(duration),
                "velocity": float(note.velocity / 127), "track": index,
            })
        if notes:
            tracks.append({"index": index, "name": instrument.name[:255], "instrument": int(instrument.program), "notes": notes})
    notes = [note for track in tracks for note in track["notes"]]
    if not notes:
        raise ValueError("No playable piano notes were found. Choose notes between A0 and C8.")
    return {
        "tracks": tracks, "duration": max(note["start"] + note["duration"] for note in notes),
        "note_count": len(notes), "track_count": len(tracks), "omitted_notes": omitted,
    }
