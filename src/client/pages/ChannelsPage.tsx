import { useCallback, useEffect, useRef, useState } from 'react';
import { Globe, Flag, Search, Plus, X } from 'lucide-react';
import { api } from '../api';
import type { ChannelInfo, Country, CountryLoadResult, LoadJobStatus } from '../../shared/types';
import CountryPanel from '../components/CountryPanel';
import { clearLegacySelectedCountries, readLegacySelectedCountries } from '../countrySelection';

export interface CountryState {
  loading: boolean;
  job: LoadJobStatus | null;
  result: CountryLoadResult | null;
  error: string | null;
}

function CountryFlag({ code, emoji, size = 20 }: { code: string; emoji?: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (broken || !code || !/^[a-z]{2}$/i.test(code)) {
    return <span className="flag-fallback">{emoji ?? '🏳️'}</span>;
  }
  return (
    <img
      src={`https://flagcdn.com/w${size * 2}/${code.toLowerCase()}.png`}
      alt={emoji ?? code.toUpperCase()}
      loading="lazy"
      width={size}
      height={size}
      className="flag-img"
      onError={() => setBroken(true)}
    />
  );
}

const keyOf = (country: string, sourceKey: string) => `${country}:${sourceKey}`;
const CHANNELS_CACHE_KEY = 'iptv-manager:channels-page-state';

export default function ChannelsPage() {
  const [countries, setCountries] = useState<Country[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [selectedMap, setSelectedMap] = useState<Record<string, number>>({});
  const [active, setActive] = useState<string | null>(null);
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [source, setSource] = useState<'default' | 'online'>('default');
  const [onlineChannels, setOnlineChannels] = useState<ChannelInfo[]>([]);
  const [onlineLoadedAt, setOnlineLoadedAt] = useState<string | null>(null);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [byCode, setByCode] = useState<Record<string, CountryState>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const pollTimers = useRef<Record<string, number>>({});
  const countrySaveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const restoredCache = useRef(false);

  useEffect(() => {
    try {
      const cached = sessionStorage.getItem(CHANNELS_CACHE_KEY);
      if (cached) {
        const saved = JSON.parse(cached) as Record<string, CountryState>;
        setByCode(Object.fromEntries(
          Object.entries(saved).map(([code, state]) => [code, { ...state, loading: false, job: null }]),
        ));
      }
    } catch {
      
    }
    restoredCache.current = true;
    void Promise.all([api.countries(), api.selectedCountries(), api.selected()])
      .then(async ([countryList, preference, list]) => {
        let selectedCodes = preference.countries;
        if (!preference.initialized) {
          const legacyCodes = readLegacySelectedCountries();
          if (legacyCodes.length > 0) {
            selectedCodes = await api.saveSelectedCountries(legacyCodes);
          }
        }
        clearLegacySelectedCountries();
        setCountries(countryList);
        setSelected(new Set(selectedCodes));
        setActive(selectedCodes[0] ?? null);
        const m: Record<string, number> = {};
        for (const s of list) m[keyOf(s.country, s.sourceKey)] = s.id;
        setSelectedMap(m);
      })
      .catch((e) => setNotice(e instanceof Error ? e.message : String(e)));
  }, []);

  useEffect(() => {
    if (source !== 'online') return;
    setOnlineLoading(true);
    void api.onlineStreamChannels()
      .then((result) => { setOnlineChannels(result.channels); setOnlineLoadedAt(result.loadedAt); })
      .catch((e) => setNotice(e instanceof Error ? e.message : String(e)))
      .finally(() => setOnlineLoading(false));
  }, [source]);

  useEffect(() => {
    if (!restoredCache.current) return;
    try {
      sessionStorage.setItem(CHANNELS_CACHE_KEY, JSON.stringify(byCode));
    } catch {
      
    }
  }, [byCode]);

  const filtered = countries.filter(
    (c) => !selected.has(c.code) && (
      c.name.toLowerCase().includes(query.toLowerCase()) ||
      c.code.toLowerCase().includes(query.toLowerCase())),
  );

  const startLoad = useCallback(async (code: string, force: boolean) => {
    setByCode((prev) => ({
      ...prev,
      [code]: { loading: true, job: null, result: null, error: null },
    }));
    if (pollTimers.current[code]) window.clearInterval(pollTimers.current[code]);
    try {
      const job = await api.startLoad(code, force);
      setByCode((prev) => ({
        ...prev,
        [code]: { loading: true, job, result: null, error: null },
      }));

      const timer = window.setInterval(async () => {
        try {
          const s = await api.loadStatus(code);
          if (s.state === 'done') {
            const result = await api.loadResult(code);
            window.clearInterval(timer);
            delete pollTimers.current[code];
            setByCode((prev) => ({
              ...prev,
              [code]: { loading: false, job: s, result, error: null },
            }));
            setNotice(`A(z) ${code.toUpperCase()} betöltése kész.`);
          } else if (s.state === 'error') {
            window.clearInterval(timer);
            delete pollTimers.current[code];
            setByCode((prev) => ({
              ...prev,
              [code]: { loading: false, job: s, result: null, error: 'Betöltési hiba történt' },
            }));
          } else {
            setByCode((prev) => ({
              ...prev,
              [code]: { loading: true, job: s, result: null, error: null },
            }));
          }
        } catch {
          window.clearInterval(timer);
          delete pollTimers.current[code];
          setByCode((prev) => ({
            ...prev,
            [code]: { loading: false, job: null, result: prev[code]?.result ?? null, error: 'A betöltés állapotának lekérése megszakadt.' },
          }));
        }
      }, 1000);
      pollTimers.current[code] = timer;
    } catch (e) {
      setByCode((prev) => ({
        ...prev,
        [code]: {
          loading: false,
          job: null,
          result: null,
          error: e instanceof Error ? e.message : String(e),
        },
      }));
    }
  }, []);

  useEffect(() => {
    if (source !== 'default' || !active || !selected.has(active)) return;
    let cancelled = false;
    const refresh = (initial = false) => {
      if (pollTimers.current[active]) return;
      void api.loadResult(active)
      .then((result) => {
        if (cancelled || pollTimers.current[active]) return;
        setByCode((prev) => ({
          ...prev,
          [active]: { loading: false, job: null, result, error: null },
        }));
      })
      .catch(() => {
        if (!cancelled && initial && !pollTimers.current[active]) void startLoad(active, false);
      });
    };
    const onFocus = () => refresh();
    refresh(true);
    const timer = window.setInterval(() => refresh(), 30_000);
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [active, selected, source, startLoad]);

  const toggleCountry = (code: string) => {
    const next = new Set(selected);
    const isSelecting = !next.has(code);
    if (isSelecting) next.add(code);
    else next.delete(code);
    setSelected(next);
    countrySaveQueue.current = countrySaveQueue.current
      .catch(() => undefined)
      .then(() => api.saveSelectedCountries([...next]))
      .catch((e) => setNotice(e instanceof Error ? e.message : String(e)));

    if (isSelecting) {
      setActive(code);
    } else if (active === code) {
      setActive([...selected].filter((item) => item !== code)[0] ?? null);
    }
  };

  useEffect(() => {
    const timers = pollTimers.current;
    return () => {
      for (const code of Object.keys(timers)) window.clearInterval(timers[code]);
    };
  }, []);

  const addChannel = async (ch: ChannelInfo) => {
    const key = keyOf(ch.country, ch.key);
    if (selectedMap[key]) return;
    try {
      const row = await api.addSelected(ch);
      setSelectedMap((prev) => ({ ...prev, [key]: row.id }));
      setNotice(
        `Hozzáadva a kiválasztottakhoz: ${ch.name}${row.active === 0 ? ' (újraaktiválva)' : ''}`,
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    }
  };

  const removeChannel = async (ch: ChannelInfo) => {
    const key = keyOf(ch.country, ch.key);
    const id = selectedMap[key];
    if (!id) return;
    try {
      await api.removeSelected(id);
      setSelectedMap((prev) => { const n = { ...prev }; delete n[key]; return n; });
      setNotice(`Eltávolítva: ${ch.name}`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="page">
      <h1>Csatorna kiválasztás</h1>
      {notice && (
        <div className="alert alert-ok" onClick={() => setNotice(null)}>
          {notice}
        </div>
      )}

      <section className="card channels-config">
        <div className={`channels-config-layout${source === 'online' ? ' online' : ''}`}>
          <div className="channel-source-options">
            <h2><Globe size={17} /> Csatornaforrás</h2>
            <label><input type="radio" checked={source === 'default'} onChange={() => { setSource('default'); setActive([...selected][0] ?? null); }} /> Alapértelmezett forrás</label>
            <label><input type="radio" checked={source === 'online'} onChange={() => { setSource('online'); setActive(null); }} /> onlinestream.live</label>
          </div>

          {source === 'default' && <div className="selected-countries-panel">
            <div className="selected-countries-heading">
              <h2><Flag size={17} /> Kiválasztott országok <span className="hint">{selected.size}</span></h2>
              <button className="btn-primary" onClick={() => setShowCountryPicker((open) => !open)}>
                {showCountryPicker ? <X size={15} /> : <Plus size={15} />} {showCountryPicker ? 'Bezárás' : 'Ország hozzáadása'}
              </button>
            </div>
            {selected.size > 0 ? <div className="chips">
              {[...selected].sort().map((code) => {
                const country = countries.find((item) => item.code === code);
                const name = country?.name ?? code.toUpperCase();
                return (
                  <span key={code} className={`chip country-selection${active === code ? ' on' : ''}`}>
                    <button className="country-selection-name" onClick={() => setActive(code)}>
                      <CountryFlag code={code} emoji={country?.flag} /> {name}
                    </button>
                    <button className="country-selection-remove" aria-label={`${name} eltávolítása`} title="Ország eltávolítása" onClick={() => toggleCountry(code)}><X size={14} /></button>
                  </span>
                );
              })}
            </div> : <p className="hint">Válassz országot az elérhető csatornák betöltéséhez.</p>}
            {showCountryPicker && <div className="country-picker">
              <div className="row">
                <div className="search-wrap">
                  <Search size={15} />
                  <input
                    placeholder="Keresés ország szerint…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
              </div>
              <div className="country-list">
                {filtered.map((c) => (
                  <label key={c.code} className="country-chip">
                    <input type="checkbox" checked={false} onChange={() => toggleCountry(c.code)} />
                    {c.flag && <CountryFlag code={c.code} emoji={c.flag} />} {c.name} ({c.code.toUpperCase()})
                  </label>
                ))}
                {filtered.length === 0 && <p className="hint">Nincs hozzáadható ország a keresésnek megfelelően.</p>}
              </div>
            </div>}
          </div>}
        </div>
      </section>

      {source === 'online' && <section className="card">
        <h2>onlinestream.live csatornák</h2>
        <div className="row bulk-actions">
          <button className="btn-primary" onClick={() => { setOnlineLoading(true); void api.loadOnlineStream().then((result) => { setOnlineChannels(result.channels); setOnlineLoadedAt(result.loadedAt); }).catch((e) => setNotice(e instanceof Error ? e.message : String(e))).finally(() => setOnlineLoading(false)); }} disabled={onlineLoading}>
            {onlineLoading ? 'Betöltés…' : 'Betöltés / frissítés'}
          </button>
          <button className="btn-primary" onClick={() => onlineChannels.forEach((channel) => { if (!selectedMap[keyOf(channel.country, channel.key)]) void addChannel(channel); })} disabled={onlineChannels.length === 0}>
            Mind hozzáadása
          </button>
          <button className="danger" onClick={() => onlineChannels.forEach((channel) => { if (selectedMap[keyOf(channel.country, channel.key)]) void removeChannel(channel); })} disabled={onlineChannels.length === 0}>
            Mind eltávolítása
          </button>
          {onlineLoadedAt && <span className="hint">Utolsó betöltés: {new Date(onlineLoadedAt).toLocaleString('hu-HU', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>}
        </div>
        <div className="chanlist">
          {onlineChannels.map((channel) => (
            <div className="chanitem channel-option" key={channel.key}>
              {channel.logo ? <img src={channel.logo} alt="" loading="lazy" /> : <div className="no-logo" />}
              <div className="chandata"><div className="channame">{channel.name}</div><div className="chanurl">{channel.url}</div></div>
              {selectedMap[keyOf(channel.country, channel.key)] ? <button className="danger" onClick={() => void removeChannel(channel)}>Eltávolítás</button> : <button className="btn-primary" onClick={() => void addChannel(channel)}>Hozzáadás</button>}
            </div>
          ))}
        </div>
      </section>}

      {active && (
        <CountryPanel
          key={active}
          code={active}
          state={byCode[active] ?? { loading: false, job: null, result: null, error: null }}
          onLoad={(force) => startLoad(active, force)}
          selectedMap={selectedMap}
          onAdd={addChannel}
          onRemove={removeChannel}
        />
      )}
    </div>
  );
}
