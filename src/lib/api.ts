import type { MidiNote, MidiSong } from './midi';

export interface User {
  id: string;
  username: string;
}

export interface Preferences {
  volume: number;
  showKeyLabels: boolean;
}

export interface SongSummary {
  id: string;
  title: string;
  fileName: string;
  duration: number;
  trackCount: number;
  noteCount: number;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface SavedSong extends SongSummary {
  notes: MidiNote[];
  omittedNotes: number;
  tracks: { index: number; name: string; instrument: number; noteCount: number }[];
}

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

function errorMessage(payload: unknown, status: number): string {
  const detail = payload && typeof payload === 'object' && 'detail' in payload
    ? (payload as { detail: unknown }).detail : null;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    const messages = detail.map(item => {
      if (!item || typeof item !== 'object' || typeof item.msg !== 'string') return '';
      const field = Array.isArray(item.loc) ? item.loc.at(-1) : null;
      return `${typeof field === 'string' ? `${field}: ` : ''}${item.msg}`;
    }).filter(Boolean);
    if (messages.length) return messages.join(' ');
  }
  if (status === 401) return 'Your session has ended. Sign in again to use your library.';
  if (status === 413) return 'Choose a MIDI file smaller than 20 MB.';
  if (status === 429) return 'Too many attempts. Please wait a minute and try again.';
  return 'The library request could not be completed. Please try again.';
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...options.headers },
    });
  } catch {
    throw new ApiError(0, 'Library unavailable. You can still play local MIDI files.');
  }
  if (response.status === 204) return undefined as T;
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError(response.status, 'Library unavailable. You can still play local MIDI files.');
  }
  if (!response.ok) throw new ApiError(response.status, errorMessage(payload, response.status));
  return payload as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const api = {
  getMe: () => request<User>('/auth/me'),
  register: (username: string, password: string) => request<User>('/auth/register', json('POST', { username, password })),
  login: (username: string, password: string) => request<User>('/auth/login', json('POST', { username, password })),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  listSongs: () => request<SongSummary[]>('/songs'),
  saveSong: (song: MidiSong) => {
    if (!song.source) return Promise.reject(new ApiError(0, 'Import the original MIDI file before saving it.'));
    const data = new FormData();
    data.append('file', new Blob([song.source], { type: 'audio/midi' }), song.name);
    data.append('title', song.name.replace(/\.midi?$/i, '').slice(0, 120));
    return request<SavedSong>('/songs', { method: 'POST', body: data });
  },
  getSong: (id: string) => request<SavedSong>(`/songs/${encodeURIComponent(id)}`),
  updateSong: (id: string, patch: { title?: string; position?: number }) => request<SongSummary>(
    `/songs/${encodeURIComponent(id)}`, { ...json('PATCH', patch), keepalive: true },
  ),
  deleteSong: (id: string) => request<void>(`/songs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getPreferences: () => request<Preferences>('/preferences'),
  updatePreferences: (preferences: Preferences) => request<Preferences>('/preferences', json('PUT', preferences)),
};
