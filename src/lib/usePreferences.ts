import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Preferences, type User } from './api';

const defaults: Preferences = { volume: 1, showKeyLabels: true };

export function usePreferences(user: User | null) {
  const [preferences, setPreferences] = useState<Preferences>(defaults);
  const [status, setStatus] = useState<'local' | 'loading' | 'saving' | 'saved' | 'error'>('local');
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const revision = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pendingSave = useRef<(() => Promise<unknown>) | null>(null);

  useEffect(() => {
    const current = ++generation.current;
    if (timer.current) clearTimeout(timer.current);
    pendingSave.current = null;
    setPreferences(defaults);
    setError(null);
    if (!user) {
      setStatus('local');
      return;
    }
    setStatus('loading');
    api.getPreferences().then(value => {
      if (current !== generation.current) return;
      setPreferences(value);
      setStatus('saved');
    }).catch(() => {
      if (current !== generation.current) return;
      setStatus('error');
      setError('Your preferences could not be loaded. Changes will apply here until you can save again.');
    });
    return () => {
      generation.current++;
      if (timer.current) clearTimeout(timer.current);
      pendingSave.current = null;
    };
  }, [user?.id]);

  const change = useCallback((patch: Partial<Preferences>) => {
    const next = { ...preferences, ...patch };
    setPreferences(next);
    setError(null);
    if (!user) return;
    const current = generation.current;
    const changeNumber = ++revision.current;
    setStatus('saving');
    if (timer.current) clearTimeout(timer.current);
    const save = () => {
      pendingSave.current = null;
      timer.current = null;
      // Serialize writes so a slower earlier update cannot overwrite a newer one.
      queue.current = queue.current.catch(() => undefined).then(async () => {
        if (current !== generation.current) return;
        try {
          await api.updatePreferences(next);
          if (current === generation.current && changeNumber === revision.current) setStatus('saved');
        } catch {
          if (current !== generation.current || changeNumber !== revision.current) return;
          setStatus('error');
          setError('Your changes are active here, but could not be saved. Try changing a setting again.');
        }
      });
      return queue.current;
    };
    pendingSave.current = save;
    timer.current = setTimeout(() => void save(), 450);
  }, [preferences, user]);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    await (pendingSave.current ? pendingSave.current() : queue.current);
  }, []);

  return { preferences, change, status, error, flush };
}
