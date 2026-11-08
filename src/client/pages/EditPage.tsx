import { useEffect, useState } from 'react';
import { RefreshCw, Wand2, Tv, RadioTower } from 'lucide-react';
import { api } from '../api';
import type { GenerateSummary, SelectedChannel } from '../../shared/types';
import ChannelEditor from '../components/ChannelEditor';
import ChannelOrderEditor from '../components/ChannelOrderEditor';

export default function EditPage() {
  const [channels, setChannels] = useState<SelectedChannel[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [epgTotal, setEpgTotal] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [tab, setTab] = useState<'active' | 'inactive' | 'order'>('active');

  const load = async () => {
    const list = await api.selected();
    setChannels(list);
  };

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : String(e)));
    void api
      .epgIdCount()
      .then(setEpgTotal)
      .catch(() => setEpgTotal(null));
  }, []);

  const update = async (
    id: number,
    patch: { url?: string; customName?: string; epgId?: string; logoOverride?: string },
  ) => {
    try {
      await api.updateSelected(id, patch);
      setError(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const remove = async (id: number) => {
    try {
      await api.removeSelected(id);
      await load();
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const saveOrder = async (ids: number[]) => {
    try {
      await api.reorderSelected(ids);
      await load();
      setNotice('A csatornasorrend mentve.');
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const refreshStreams = async () => {
    setRefreshing(true);
    setNotice(null);
    setError(null);
    try {
      const r = await api.refreshSelected();
      setNotice(
        `Újraellenőrizve: ${r.ok} élő, ${r.failed} nem elérhető (${r.deactivated} inaktívvá téve).`,
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRefreshing(false);
    }
  };

  const generate = async () => {
    setGenerating(true);
    setNotice(null);
    setError(null);
    try {
      const res = await api.generate();
      summarize(res);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setGenerating(false);
    }
  };

  const summarize = (res: GenerateSummary) => {
    const parts: string[] = [];
    if (res.m3u)
      parts.push(
        `M3U: ${res.m3u.ok ? `✔ ${res.m3u.channelCount} csatorna` : 'hiba'}${
          res.m3u.skipped.length ? ` (${res.m3u.skipped.length} kihagyva)` : ''
        }`,
      );
    if (res.epg)
      parts.push(
        `EPG: ${res.epg.ok ? `✔ (${res.epg.countries.join(', ')})` : 'hiba'}${
          res.epg.skippedCountries.length
            ? ` (${res.epg.skippedCountries.length} ország kimaradt)`
            : ''
        }`,
      );
    setNotice(`Generálás: ${parts.join(', ')}`);
  };

  const active = channels.filter((c) => c.active === 1);
  const inactive = channels.filter((c) => c.active === 0);

  return (
    <div className="page">
      <h1>Csatornák szerkesztése</h1>
      {error && (
        <div className="alert alert-error" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      {notice && (
        <div className="alert alert-ok" onClick={() => setNotice(null)}>
          {notice}
        </div>
      )}

      <section className="card">
        <div className="row wrap">
          <button onClick={() => refreshStreams()} disabled={refreshing}>
            <RefreshCw size={15} />
            {refreshing ? 'Ellenőrzés…' : 'Stream-ek ellenőrzése'}
          </button>
          <button className="btn-primary" onClick={() => generate()} disabled={generating}>
            <Wand2 size={15} />
            {generating ? 'Generálás…' : 'M3U + EPG generálása'}
          </button>
          <span className="hint">
            {channels.length} kiválasztott ·{' '}
            {epgTotal !== null ? `${epgTotal} EPG ID ismert` : 'EPG ID-k betöltése…'}
          </span>
        </div>
      </section>

      <div className="tabs" role="tablist" aria-label="Csatorna szerkesztési nézetek">
        <button className={tab === 'active' ? 'on' : ''} onClick={() => setTab('active')} role="tab">
          Aktív csatornák ({active.length})
        </button>
        <button className={tab === 'inactive' ? 'on' : ''} onClick={() => setTab('inactive')} role="tab">
          Inaktív csatornák ({inactive.length})
        </button>
        <button className={tab === 'order' ? 'on' : ''} onClick={() => setTab('order')} role="tab">
          Csatornasorrend
        </button>
      </div>

      {tab === 'active' && <section className="card">
        <h2><Tv size={17} /> Aktív csatornák ({active.length})</h2>
        {epgTotal === 0 && (
          <p className="hint warn">
            Az EPG inventár még üres. Előbb generálj EPG-t a Beállítások oldalon, hogy működjön az
            EPG ID tippelés és ellenőrzés.
          </p>
        )}
        {active.length === 0 && (
          <p className="hint">Nincs aktív kiválasztott csatorna. Menj a Csatornák oldalra.</p>
        )}
        <div className="chanlist">
          {active.map((ch) => (
            <ChannelEditor key={ch.id} ch={ch} onSave={update} onRemove={remove} />
          ))}
        </div>
      </section>}

      {tab === 'inactive' && (
        <section className="card">
          <h2>
            <RadioTower size={17} />
            Inaktív csatornák ({inactive.length}) – a stream nem elérhető, vagy eltűnt a forrásból
          </h2>
          <div className="chanlist">
            {inactive.map((ch) => (
              <ChannelEditor key={ch.id} ch={ch} onSave={update} onRemove={remove} />
            ))}
          </div>
        </section>
      )}

      {tab === 'order' && (
        <section className="card">
          <h2><Wand2 size={17} /> Csatornasorrend módosítása</h2>
          <ChannelOrderEditor channels={active} onSave={saveOrder} />
        </section>
      )}
    </div>
  );
}
