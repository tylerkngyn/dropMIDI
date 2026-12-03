import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './api';
import type { MidiSong } from './midi';

afterEach(() => vi.unstubAllGlobals());

describe('library API boundary', () => {
  it('sends credentials in a JSON body using same-origin cookies', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'user', username: 'pianist' }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    await expect(api.login('pianist', 'a long passphrase')).resolves.toEqual({ id: 'user', username: 'pianist' });
    expect(fetch).toHaveBeenCalledWith('/api/auth/login', expect.objectContaining({
      credentials: 'same-origin',
      method: 'POST',
      body: JSON.stringify({ username: 'pianist', password: 'a long passphrase' }),
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    }));
  });

  it('uploads original MIDI bytes rather than trusting client note metadata', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'saved' }), { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    const source = new Uint8Array([77, 84, 104, 100]).buffer;
    const song: MidiSong = { name: 'my-song.MIDI', notes: [], duration: 1, trackCount: 1, omittedNotes: 0, source };
    await api.saveSong(song);
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('/api/songs');
    const form = options.body as FormData;
    const file = form.get('file') as File;
    expect(file.name).toBe('my-song.MIDI');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array(source));
    expect(form.get('title')).toBe('my-song');
    expect(form.has('notes')).toBe(false);
    expect(options.headers['Content-Type']).toBeUndefined();
  });

  it('retains HTTP status and converts validation errors into readable messages', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: [{ loc: ['body', 'username'], msg: 'Use at least 3 characters' }] }), { status: 422 })));
    await expect(api.register('a', 'long enough password')).rejects.toMatchObject({ status: 422, message: 'username: Use at least 3 characters' });
  });

  it('handles session expiry, empty logout responses, and unavailable servers', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetch);
    await expect(api.getMe()).rejects.toMatchObject({ status: 401 });
    await expect(api.logout()).resolves.toBeUndefined();
    await expect(api.listSongs()).rejects.toEqual(new ApiError(0, 'Library unavailable. You can still play local MIDI files.'));
  });
});
