import type { Preferences } from '../lib/api';

interface Props {
  preferences: Preferences;
  onChange: (patch: Partial<Preferences>) => void;
  status: 'local' | 'loading' | 'saving' | 'saved' | 'error';
  error: string | null;
}

export default function PlaybackPreferences({ preferences, onChange, status, error }: Props) {
  return (
    <section className="playback-preferences" aria-label="Playback preferences">
      <div className="preference-fields">
        <label className="volume-setting">
          <span>Volume</span>
          <input aria-label="Volume" type="range" min={0} max={1} step={0.01}
            value={preferences.volume} disabled={status === 'loading'}
            onChange={event => onChange({ volume: Number(event.currentTarget.value) })} />
          <output>{Math.round(preferences.volume * 100)}%</output>
        </label>
        <label className="label-setting">
          <input type="checkbox" checked={preferences.showKeyLabels} disabled={status === 'loading'}
            onChange={event => onChange({ showKeyLabels: event.currentTarget.checked })} />
          Show key labels
        </label>
      </div>
      <p className="preference-status" role="status">{error || (
        status === 'loading' ? 'Loading preferences…' : status === 'saving' ? 'Saving preferences…'
          : status === 'saved' ? 'Preferences saved' : 'Sign in to remember your preferences.'
      )}</p>
    </section>
  );
}
