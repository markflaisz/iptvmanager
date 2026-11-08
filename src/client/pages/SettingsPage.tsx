import { useEffect, useState } from 'react';
import { Server, CalendarClock, Zap, Link2, RotateCcw, Save } from 'lucide-react';
import { api } from '../api';
import { DEFAULT_SOURCE_URLS, type GenStatus, type Settings } from '../../shared/types';

export default function SettingsPage() {
  const [status, setStatus] = useState<GenStatus | null>(null);
  const [ipDraft, setIpDraft] = useState('');
  const [m3uHours, setM3uHours] = useState('12');
  const [epgHours, setEpgHours] = useState('12');
  const [epgPastDays, setEpgPastDays] = useState('0');
  const [epgFutureDays, setEpgFutureDays] = useState('3');
  const [playlistIndexUrl, setPlaylistIndexUrl] = useState('');
  const [playlistCountryUrlTemplate, setPlaylistCountryUrlTemplate] = useState('');
  const [playlistApiUrl, setPlaylistApiUrl] = useState('');
  const [epgGuideUrl, setEpgGuideUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState<null | 'm3u' | 'epg' | 'all'>(null);
  const [restarting, setRestarting] = useState(false);

  const reload = async () => {
    const [s, cfg] = await Promise.all([api.getStatus(), api.getSettings()]);
    setStatus(s);
    setIpDraft(cfg.serverIpOverride ?? '');
    setM3uHours(String(cfg.m3uIntervalHours));
    setEpgHours(String(cfg.epgIntervalHours));
    setEpgPastDays(String(cfg.epgPastDays));
    setEpgFutureDays(String(cfg.epgFutureDays));
    setPlaylistIndexUrl(cfg.playlistIndexUrl);
    setPlaylistCountryUrlTemplate(cfg.playlistCountryUrlTemplate);
    setPlaylistApiUrl(cfg.playlistApiUrl);
    setEpgGuideUrl(cfg.epgGuideUrl);
  };

  useEffect(() => {
    void reload().catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const next: Settings = {
        serverIpOverride: ipDraft.trim() || null,
        m3uIntervalHours: Number.parseFloat(m3uHours) || 0,
        epgIntervalHours: Number.parseFloat(epgHours) || 0,
        epgPastDays: Number.parseFloat(epgPastDays) || 0,
        epgFutureDays: Number.parseFloat(epgFutureDays) || 0,
        playlistIndexUrl: playlistIndexUrl.trim(),
        playlistCountryUrlTemplate: playlistCountryUrlTemplate.trim(),
        playlistApiUrl: playlistApiUrl.trim(),
        epgGuideUrl: epgGuideUrl.trim(),
      };
      await api.saveSettings(next);
      setMessage('Beállítások mentve.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const restart = async () => {
    setRestarting(true);
    setMessage(null);
    try {
      await api.restartServer();
      setMessage('A szerver újraindul. Frissítés néhány másodperc múlva...');
      setTimeout(() => {
        void reload().catch(() => setError('A szerver még indul...'));
      }, 4000);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRestarting(false);
    }
  };

  const generate = async (kind: 'm3u' | 'epg' | 'all') => {
    setGenerating(kind);
    setMessage(null);
    setError(null);
    try {
      const result = await api.generate(kind === 'all' ? undefined : [kind]);
      const summary: string[] = [];
      if (result.m3u) {
        const skipped = result.m3u.skipped.length;
        summary.push(`M3U ${result.m3u.ok ? `✔ (${result.m3u.channelCount} csatorna${skipped ? `, ${skipped} kihagyva` : ''})` : '✘'}`);
      }
      if (result.epg) {
        summary.push(`EPG ${result.epg.ok ? `✔ (${result.epg.countries.join(', ') || '–'})` : '✘'}`);
      }
      setMessage(`Generálás kész: ${summary.join(', ')}`);
      void reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setGenerating(null);
    }
  };

  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setMessage('URL a vágólapra másolva.');
  };

  const resetSourceUrls = async () => {
    setSaving(true);
    setError(null);
    try {
      const next: Settings = {
        serverIpOverride: ipDraft.trim() || null,
        m3uIntervalHours: Number.parseFloat(m3uHours) || 0,
        epgIntervalHours: Number.parseFloat(epgHours) || 0,
        epgPastDays: Number.parseFloat(epgPastDays) || 0,
        epgFutureDays: Number.parseFloat(epgFutureDays) || 0,
        ...DEFAULT_SOURCE_URLS,
      };
      await api.saveSettings(next);
      setPlaylistIndexUrl(next.playlistIndexUrl);
      setPlaylistCountryUrlTemplate(next.playlistCountryUrlTemplate);
      setPlaylistApiUrl(next.playlistApiUrl);
      setEpgGuideUrl(next.epgGuideUrl);
      setMessage('A külső forrás URL-ek visszaálltak és el lettek mentve.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page">
      <h1>Beállítások</h1>

      {error && (
        <div className="alert alert-error" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      {message && (
        <div className="alert alert-ok" onClick={() => setMessage(null)}>
          {message}
        </div>
      )}

      <section className="card">
        <h2><Server size={17} /> Szerver IP</h2>
        <p className="hint">
          Automatikusan érzékelt vagy felülírt IP - ez csak a lejátszóba illesztett URL-ekhez kell.
          A szerver mindig a 0.0.0.0 címen hallgat.
        </p>
        <div className="row">
          <input
            type="text"
            value={ipDraft}
            placeholder={`Automatikus: ${status?.serverIp ?? '…'}`}
            onChange={(e) => setIpDraft(e.target.value)}
          />
          <button className="btn-primary" onClick={() => save()} disabled={saving}>
            <Save size={15} />
            {saving ? 'Mentés…' : 'Mentés'}
          </button>
        </div>
        <p className="hint">
          Jelenlegi megjelenített IP: <strong>{status?.serverIp ?? '…'}</strong>
        </p>
        <div className="row">
          <button className="danger" onClick={() => restart()} disabled={restarting}>
            <RotateCcw size={15} />
            {restarting ? 'Újraindítás…' : 'Restart server'}
          </button>
        </div>
      </section>

      <section className="card">
        <h2><Link2 size={17} /> Elérési útvonalak</h2>
        <div className="fileline">
          <span>Lejátszólista:</span>
          <code>{status?.m3uUrl ?? '…'}</code>
          <button className="btn-primary" onClick={() => copy(status?.m3uUrl ?? '')}>Másolás</button>
        </div>
        <div className="fileline">
          <span>EPG:</span>
          <code>{status?.epgUrl ?? '…'}</code>
          <button className="btn-primary" onClick={() => copy(status?.epgUrl ?? '')}>Másolás</button>
        </div>
      </section>

      <section className="card">
        <h2><Link2 size={17} /> Külső források</h2>
        <p className="hint">A playlist- és EPG-letöltések ezekről a címekről történnek. Az ország playlist URL-jében a <code>{'{code}'}</code> helyőrző maradjon meg.</p>
        <label className="field">Playlist országlista URL<input type="url" value={playlistIndexUrl} onChange={(e) => setPlaylistIndexUrl(e.target.value)} /></label>
        <label className="field">Ország playlist URL-sablon<input type="url" value={playlistCountryUrlTemplate} onChange={(e) => setPlaylistCountryUrlTemplate(e.target.value)} /></label>
        <label className="field">Playlist API fallback URL<input type="url" value={playlistApiUrl} onChange={(e) => setPlaylistApiUrl(e.target.value)} /></label>
        <label className="field">EPG guide URL<input type="url" value={epgGuideUrl} onChange={(e) => setEpgGuideUrl(e.target.value)} /></label>
        <div className="row wrap">
          <button className="btn-primary" onClick={() => save()} disabled={saving}>
            <Save size={15} /> {saving ? 'Mentés…' : 'Források mentése'}
          </button>
          <button type="button" onClick={() => void resetSourceUrls()} disabled={saving}>
            Visszaállítás
          </button>
        </div>
      </section>

      <section className="card">
        <h2><CalendarClock size={17} /> Generálási ütemezés</h2>
        <p className="hint">0 óra = az adott fájl automatikus generálása kikapcsolva.</p>
        <div className="row wrap">
          <label>
            M3U minden
            <input
              type="number"
              min={0}
              max={168}
              value={m3uHours}
              onChange={(e) => setM3uHours(e.target.value)}
            />
            órában
          </label>
          <label>
            EPG minden
            <input
              type="number"
              min={0}
              max={168}
              value={epgHours}
              onChange={(e) => setEpgHours(e.target.value)}
            />
            órában
          </label>
          <button className="btn-primary" onClick={() => save()} disabled={saving}>
            <Save size={15} />
            {saving ? 'Mentés…' : 'Mentés'}
          </button>
        </div>
      </section>

      <section className="card">
        <h2>EPG időablak</h2>
        <p className="hint">Az epg.xml a generálás időpontjához képest ebbe az időintervallumba eső műsorokat tartalmazza.</p>
        <div className="row wrap">
          <label>
            Visszamenőleg
            <input type="number" min={0} max={30} value={epgPastDays} onChange={(e) => setEpgPastDays(e.target.value)} /> nap
          </label>
          <label>
            Előre
            <input type="number" min={0} max={30} value={epgFutureDays} onChange={(e) => setEpgFutureDays(e.target.value)} /> nap
          </label>
          <button className="btn-primary" onClick={() => save()} disabled={saving}>
            <Save size={15} /> {saving ? 'Mentés…' : 'Mentés'}
          </button>
        </div>
      </section>

      <section className="card">
        <h2><Zap size={17} /> Generálás most</h2>
        <div className="row wrap">
          <button onClick={() => generate('m3u')} disabled={generating !== null}>
            {generating === 'm3u' ? 'Generálás…' : 'M3U generálása'}
          </button>
          <button onClick={() => generate('epg')} disabled={generating !== null}>
            {generating === 'epg' ? 'Generálás…' : 'EPG generálása'}
          </button>
          <button className="btn-primary" onClick={() => generate('all')} disabled={generating !== null}>
            {generating === 'all' ? 'Generálás…' : 'Mindkettő generálása'}
          </button>
        </div>
      </section>

    </div>
  );
}
