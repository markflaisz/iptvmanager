import { useEffect, useState } from 'react';
import { Download, Plus, ListVideo, RefreshCw, Trash2, Search } from 'lucide-react';
import type { ChannelInfo, CountryLoadChange } from '../../shared/types';
import type { CountryState } from '../pages/ChannelsPage';
import { api } from '../api';

export default function CountryPanel({
  code,
  state,
  onLoad,
  selectedMap,
  onAdd,
  onRemove,
}: {
  code: string;
  state: CountryState;
  onLoad: (force: boolean) => void;
  selectedMap: Record<string, number>;
  onAdd: (ch: ChannelInfo) => void;
  onRemove: (ch: ChannelInfo) => void;
}) {
  const [tab, setTab] = useState<'available' | 'changes'>('available');
  const [category, setCategory] = useState<string>('Összes');
  const [searchInput, setSearchInput] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [changes, setChanges] = useState<CountryLoadChange[]>([]);
  const [changesError, setChangesError] = useState<string | null>(null);

  useEffect(() => {
    if (tab !== 'changes') return;
    let cancelled = false;
    const refreshChanges = () => {
      void api.loadChanges(code)
        .then((result) => { if (!cancelled) { setChanges(result); setChangesError(null); } })
        .catch((error) => { if (!cancelled) setChangesError(error instanceof Error ? error.message : String(error)); });
    };
    refreshChanges();
    const timer = window.setInterval(refreshChanges, 60_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [code, tab, state.result?.loadedAt]);
 
  const isAdded = (ch: ChannelInfo) => selectedMap[`${code}:${ch.key}`] !== undefined;
  const available = state.result?.channels ?? [];
  const categories = ['Összes', ...Array.from(new Set(available.map((ch) => ch.groupTitle?.trim() || 'Egyéb'))).sort((a, b) => a.localeCompare(b, 'hu'))];
  const filteredAvailable = available.filter((channel) => {
    const matchesCategory = category === 'Összes' || (channel.groupTitle?.trim() || 'Egyéb') === category;
    const normalizedSearch = searchTerm.toLocaleLowerCase('hu-HU');
    const matchesSearch = !normalizedSearch || [channel.name, channel.tvgId, channel.groupTitle, channel.url]
      .some((value) => value?.toLocaleLowerCase('hu-HU').includes(normalizedSearch));
    return matchesCategory && matchesSearch;
  });
  const currentList =
    tab === 'available'
      ? filteredAvailable
      : [...new Map(changes.flatMap((change) => [...change.added, ...change.removed]).map((channel) => [channel.key, channel])).values()];
  const anyAdded = currentList.some((ch) => isAdded(ch));

  return (
    <section className="card">
      <h2>{code.toUpperCase()} – csatornák</h2>
      <div className="row">
        <button className="btn-primary" onClick={() => onLoad(true)} disabled={state.loading}>
          <Download size={15} />
          {state.loading ? 'Betöltés…' : 'Betöltés / frissítés'}
        </button>
        {state.job && state.job.state === 'running' && (
          <span className="hint">
            Validálás: {state.job.processed}/{state.job.total} · élő: {state.job.valid}
          </span>
        )}
        {state.error && <span className="badge badge-error">{state.error}</span>}
      </div>

      <div className="tabs">
        <button className={tab === 'available' ? 'on' : ''} onClick={() => setTab('available')}>
          <ListVideo size={15} /> Elérhető csatornák
        </button>
        <button className={tab === 'changes' ? 'on' : ''} onClick={() => setTab('changes')}>
          <RefreshCw size={15} /> Változások az utolsó betöltés óta
        </button>
      </div>

      {tab === 'available' && categories.length > 1 && (
        <div className="category-section">
          <h3>Kategóriák</h3>
          <div className="tabs category-tabs" aria-label="Csatornakategóriák">
            {categories.map((item) => (
              <button key={item} className={category === item ? 'on' : ''} onClick={() => setCategory(item)}>
                {item} ({item === 'Összes' ? available.length : available.filter((ch) => (ch.groupTitle?.trim() || 'Egyéb') === item).length})
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'available' && <form className="row channel-search" role="search" onSubmit={(event) => { event.preventDefault(); setSearchTerm(searchInput.trim()); }}>
        <div className="search-wrap">
          <Search size={15} />
          <input
            type="search"
            placeholder="Csatorna keresése név, EPG ID vagy URL alapján…"
            aria-label="Csatorna keresése"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </div>
        <button className="btn-primary" type="submit"><Search size={15} /> Keresés</button>
      </form>}

      <div className="row bulk-actions">
        <button className="btn-primary" onClick={() => { for (const ch of currentList) if (!isAdded(ch)) onAdd(ch); }} disabled={currentList.length === 0}>
          <Plus size={15} /> Mind hozzáadása
        </button>
        <button className="danger" onClick={() => { for (const ch of currentList) if (isAdded(ch)) onRemove(ch); }} disabled={!anyAdded}>
          <Trash2 size={15} /> Mind eltávolítása
        </button>
      </div>
      {tab === 'available' ? (
        <>
                    {state.result && (
            <p className="hint">
              {state.result.loadedAt
                ? `Utolsó betöltés: ${new Date(state.result.loadedAt).toLocaleString('hu-HU', {
                    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
                  })}`
                : `${state.result.channels.length} csatorna a(z) ${state.result.fetchedTotal} összesből.`}
            </p>
          )}
          {state.result?.epg && (
            <p className="hint">
              EPG: {state.result.epg.ok
                ? state.result.epg.fresh
                  ? 'frissen gyorsítótáblázva'
                  : 'régi cache használata'
                : `sikertelen (${state.result.epg.reason ?? 'ismeretlen hiba'})`}
            </p>
          )}
          <div className="chanlist">
            {currentList.map((ch) => (
              <div className="chanitem channel-option" key={ch.key}>
                {ch.logo ? <img src={ch.logo} alt="" loading="lazy" /> : <div className="no-logo" />}
                <div className="chandata">
                  <div className="channame">{ch.name}</div>
                  <div className="chanurl">{ch.url}</div>
                  {ch.groupTitle && <div className="chanmeta">{ch.groupTitle}</div>}
                </div>
                {isAdded(ch) ? (
                  <button className="danger" onClick={() => onRemove(ch)}>
                    <Trash2 size={15} /> Eltávolítás
                  </button>
                ) : (
                  <button className="btn-primary" onClick={() => onAdd(ch)}>
                    <Plus size={15} /> Hozzáadás
                  </button>
                )}
              </div>
            ))}
            {state.result && currentList.length === 0 && (
              <p className="hint">{searchTerm ? 'Nincs a keresésnek megfelelő csatorna.' : 'Nincs elérhető (élő) csatorna.'}</p>
            )}
            {!state.result && !state.loading && <p className="hint">Kattints a Betöltés gombra.</p>}
          </div>
        </>
      ) : (
        <>
          {changesError && <p className="badge badge-error">{changesError}</p>}
          {changes.length === 0 && !changesError && <p className="hint">Nincs rögzített csatornaváltozás.</p>}
          {changes.map((change) => (
            <section className="load-change" key={`${change.loadedAt}-${change.added.length}-${change.removed.length}`}>
              <h3>{new Date(change.loadedAt).toLocaleString('hu-HU', {
                year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
              })} · +{change.added.length} / −{change.removed.length}</h3>
              {change.added.length > 0 && <>
                <h4>Megjelent csatornák</h4>
                <div className="chanlist">{change.added.map((ch) => (
                  <div className="chanitem channel-option" key={`added-${ch.key}`}>
                    {ch.logo ? <img src={ch.logo} alt="" loading="lazy" /> : <div className="no-logo" />}
                    <div className="chandata"><div className="channame">{ch.name}</div><div className="chanurl">{ch.url}</div></div>
                    {isAdded(ch) ? <button className="danger" onClick={() => onRemove(ch)}><Trash2 size={15} /> Eltávolítás</button> : <button className="btn-primary" onClick={() => onAdd(ch)}><Plus size={15} /> Hozzáadás</button>}
                  </div>
                ))}</div>
              </>}
              {change.removed.length > 0 && <>
                <h4>Eltűnt csatornák</h4>
                <div className="chanlist">{change.removed.map((ch) => (
                  <div className="chanitem channel-option muted" key={`removed-${ch.key}`}>
                    {ch.logo ? <img src={ch.logo} alt="" loading="lazy" /> : <div className="no-logo" />}
                    <div className="chandata"><div className="channame">{ch.name}</div><div className="chanurl">{ch.url}</div></div>
                    {isAdded(ch) ? <button className="danger" onClick={() => onRemove(ch)}><Trash2 size={15} /> Eltávolítás</button> : <button className="btn-primary" onClick={() => onAdd(ch)}><Plus size={15} /> Hozzáadás</button>}
                  </div>
                ))}</div>
              </>}
            </section>
          ))}
        </>
      )}
    </section>
  );
}
