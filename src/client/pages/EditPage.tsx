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
  const [assigningEpg, setAssigningEpg] = useState(false);
  const [savingEpgIgnore, setSavingEpgIgnore] = useState(false);
  const [tab, setTab] = useState<'active' | 'inactive' | 'order' | 'epg'>('active');

  const load = async () => {
    const list = await api.selected();
    setChannels(list);
  };

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const [list, total] = await Promise.all([api.selected(), api.epgIdCount()]);
        if (!cancelled) { setChannels(list); setEpgTotal(total); }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    };
    const onFocus = () => void refresh();
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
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

  const setEpgIgnored = async (id: number, ignored: boolean) => {
    setSavingEpgIgnore(true);
    setError(null);
    setNotice(null);
    try {
      await api.updateSelected(id, { epgIgnored: ignored });
      await load();
      setNotice(ignored
        ? 'A csatorna EPG ellenőrzése mellőzve. A következő generálásnál már nem számít EPG-hibának.'
        : 'A csatorna EPG ellenőrzése visszaállítva.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingEpgIgnore(false);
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
      if (res.epg?.warnings.length) setError(res.epg.warnings.join(' · '));
      await load();
      setEpgTotal(await api.epgIdCount());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setGenerating(false);
    }
  };

  const assignEpgIds = async () => {
    setAssigningEpg(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.autoAssignEpgIds();
      await load();
      setNotice(`${result.updated.length} EPG ID hozzárendelve, ${result.unchanged} változatlan. A módosítások után generáld újra az M3U-t és az EPG-t.`);
      if (result.unresolved.length) {
        setError(`${result.unresolved.length} csatorna további ellenőrzést igényel az EPG ellenőrzés fülön.`);
        setTab('epg');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setAssigningEpg(false);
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
        `EPG: ${res.epg.ok ? `✔ (${res.epg.countries.join(', ')})` : 'figyelmeztetés / hiba'}${
          res.epg.skippedCountries.length
            ? ` (${res.epg.skippedCountries.length} ország kimaradt)`
            : ''
        }`,
      );
    setNotice(`Generálás: ${parts.join(', ')}`);
  };

  const active = channels.filter((c) => c.active === 1);
  const inactive = channels.filter((c) => c.active === 0);
  const epgIssues = active.filter((c) => !c.epgIgnored && c.epgStatus && c.epgStatus.state !== 'ok');
  const epgIgnored = channels.filter((c) => c.epgIgnored);

  return (
    <div className="page edit-page">
      <div className="edit-page-heading">
        <div>
          <h1>Csatornák szerkesztése</h1>
          <p className="hint">A csatornanevek, stream linkek és EPG ID-k itt módosíthatók.</p>
        </div>
        <span className="hint">{active.length} aktív · {inactive.length} inaktív · {epgTotal !== null ? `${epgTotal} EPG ID` : 'EPG ID-k betöltése…'}</span>
      </div>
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

      <div className="edit-toolbar">
        <button onClick={() => refreshStreams()} disabled={refreshing}>
          <RefreshCw size={15} />
          {refreshing ? 'Stream-ek ellenőrzése…' : 'Stream-ek ellenőrzése'}
        </button>
        <button onClick={() => void assignEpgIds()} disabled={assigningEpg || generating || refreshing || savingEpgIgnore}>
          <Wand2 size={15} />
          {assigningEpg ? 'EPG ID-k hozzárendelése…' : 'EPG ID-k automatikus hozzárendelése'}
        </button>
        <button className="btn-primary" onClick={() => generate()} disabled={generating || assigningEpg || savingEpgIgnore}>
          <Wand2 size={15} />
          {generating ? 'Generálás…' : 'M3U + EPG generálása'}
        </button>
        <span className="hint">{channels.length} csatorna a lejátszólistában</span>
      </div>

      <div className="tabs" role="tablist" aria-label="Csatorna szerkesztési nézetek">
        <button className={tab === 'active' ? 'on' : ''} onClick={() => setTab('active')} role="tab">
          Aktív csatornák ({active.length})
        </button>
        <button className={tab === 'inactive' ? 'on' : ''} onClick={() => setTab('inactive')} role="tab">
          Inaktív csatornák ({inactive.length})
        </button>
        <button className={tab === 'epg' ? 'on' : ''} onClick={() => setTab('epg')} role="tab">
          EPG ellenőrzés ({epgIssues.length})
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
      {tab === 'epg' && (
        <>
        <section className="card">
          <h2>EPG ellenőrzés ({epgIssues.length})</h2>
          <p className="hint">Itt jelennek meg a hibás ID-k és a műsoradat nélküli csatornák. Válassz új ID-t, indítsd el az automatikus hozzárendelést, vagy hagyd figyelmen kívül a csatorna EPG ellenőrzését.</p>
          {epgIssues.length === 0 && <p className="hint">Nincs jelzett EPG-probléma.</p>}
          <div className="chanlist">
            {epgIssues.map((ch) => <ChannelEditor key={ch.id} ch={ch} onSave={update}
              onEpgIgnoreChange={setEpgIgnored} epgActionPending={savingEpgIgnore || generating || assigningEpg} />)}
          </div>
        </section>
        <section className="card">
          <h2>Figyelmen kívül hagyott csatornák ({epgIgnored.length})</h2>
          <p className="hint">Ezek a csatornák nem számítanak EPG-hibának. Az ellenőrzés bármikor visszaállítható.</p>
          {epgIgnored.length === 0 && <p className="hint">Nincs figyelmen kívül hagyott csatorna.</p>}
          <div className="chanlist">
            {epgIgnored.map((ch) => <ChannelEditor key={ch.id} ch={ch} onSave={update}
              onEpgIgnoreChange={setEpgIgnored} epgActionPending={savingEpgIgnore || generating || assigningEpg} />)}
          </div>
        </section>
        </>
      )}
    </div>
  );
}
