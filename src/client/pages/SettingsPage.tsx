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
        if (result.epg.warnings.length) setError(result.epg.warnings.join(' · '));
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
    <div className="page settings-page">
      <div className="settings-page-heading">
        <div>
          <h1>Beállítások</h1>
          <p className="hint">A források, generálás és hálózati adatok egy helyen.</p>
        </div>
        {status?.serverIp && <span className="settings-server-state"><span /> Szerver elérhető</span>}
      </div>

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

      <div className="settings-layout">
        <section className="card settings-group">
          <h2><Server size={17} /> Szerver és elérési útvonalak</h2>
          <p className="hint">A megadott IP a lejátszóba illesztett címeknél jelenik meg.</p>
          <label className="field">Szerver IP
            <input type="text" value={ipDraft} placeholder={`Automatikus: ${status?.serverIp ?? '…'}`} onChange={(e) => setIpDraft(e.target.value)} />
          </label>
          <p className="hint">Jelenlegi megjelenített IP: <strong>{status?.serverIp ?? '…'}</strong></p>
          <div className="settings-paths">
            <div className="fileline"><span>Lejátszólista</span><code>{status?.m3uUrl ?? '…'}</code><button onClick={() => copy(status?.m3uUrl ?? '')}>Másolás</button></div>
            <div className="fileline"><span>EPG XML</span><code>{status?.epgUrl ?? '…'}</code><button onClick={() => copy(status?.epgUrl ?? '')}>Másolás</button></div>
          </div>
        </section>

        <section className="card settings-group">
          <h2><CalendarClock size={17} /> Ütemezés és EPG-időablak</h2>
          <p className="hint">Az automatikus futás időköze és az epg.xml műsoridő-tartománya.</p>
          <div className="settings-fields-grid">
            <label className="field">M3U generálása minden (óra)<input type="number" min={0} max={168} value={m3uHours} onChange={(e) => setM3uHours(e.target.value)} /></label>
            <label className="field">EPG generálása minden (óra)<input type="number" min={0} max={168} value={epgHours} onChange={(e) => setEpgHours(e.target.value)} /></label>
            <label className="field">EPG visszamenőleg (nap)<input type="number" min={0} max={30} value={epgPastDays} onChange={(e) => setEpgPastDays(e.target.value)} /></label>
            <label className="field">EPG előre (nap)<input type="number" min={0} max={30} value={epgFutureDays} onChange={(e) => setEpgFutureDays(e.target.value)} /></label>
          </div>
          <p className="hint">0 óra esetén az adott fájl automatikus generálása kikapcsol.</p>
        </section>

        <section className="card settings-group">
          <h2><Link2 size={17} /> Külső források</h2>
          <label className="field">EPG guide URL<input type="url" value={epgGuideUrl} onChange={(e) => setEpgGuideUrl(e.target.value)} /></label>
          <button type="button" onClick={() => void resetSourceUrls()} disabled={saving}><RotateCcw size={15} /> Alapértelmezett URL visszaállítása</button>
        </section>

        <section className="card settings-group">
          <h2><Zap size={17} /> Generálás és karbantartás</h2>
          <p className="hint">Kézi generálás és szerver-újraindítás.</p>
          <div className="row wrap settings-generation-actions">
            <button onClick={() => generate('m3u')} disabled={generating !== null}>{generating === 'm3u' ? 'M3U készül…' : 'M3U generálása'}</button>
            <button onClick={() => generate('epg')} disabled={generating !== null}>{generating === 'epg' ? 'EPG készül…' : 'EPG generálása'}</button>
            <button className="btn-primary" onClick={() => generate('all')} disabled={generating !== null}>{generating === 'all' ? 'Generálás…' : 'M3U + EPG generálása'}</button>
          </div>
          <div className="settings-maintenance">
            <span>Újraindítás után a szolgáltatás automatikusan elindul.</span>
            <button className="danger" onClick={() => restart()} disabled={restarting}><RotateCcw size={15} /> {restarting ? 'Újraindítás…' : 'Szerver újraindítása'}</button>
          </div>
        </section>
      </div>

      <div className="settings-save-bar">
        <span className="hint">A módosítások mentés után lépnek életbe.</span>
        <button className="btn-primary" onClick={() => save()} disabled={saving}><Save size={15} /> {saving ? 'Mentés…' : 'Beállítások mentése'}</button>
      </div>

    </div>
  );
}
