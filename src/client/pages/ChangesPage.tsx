import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import { api, formatDate } from '../api';
import { clearLegacySelectedCountries, readLegacySelectedCountries } from '../countrySelection';
import type { ChannelInfo, Country, CountryChanges, SelectedChannel } from '../../shared/types';

function sourceLabel(channel: ChannelInfo): string | null {
  return channel.key.startsWith('online-stream:') ? 'onlinestream.live' : null;
}

function ChangeChannel({
  channel,
  country,
  selected,
  onAdd,
  onRemove,
}: {
  channel: ChannelInfo;
  country: string;
  selected: boolean;
  onAdd: (channel: ChannelInfo) => void;
  onRemove: (channel: ChannelInfo) => void;
}) {
  const source = sourceLabel(channel);
  return (
    <div className="chanitem channel-option">
      {channel.logo ? <img src={channel.logo} alt="" loading="lazy" /> : <div className="no-logo" />}
      <div className="chandata">
        <div className="channame">{channel.name}</div>
        <div className="change-channel-meta">
          {channel.groupTitle && channel.groupTitle !== 'onlinestream.live' && <span>{channel.groupTitle}</span>}
          {source && <span className="change-source">{source}</span>}
        </div>
        <div className="chanurl">{channel.url}</div>
      </div>
      {selected ? (
        <button className="danger" onClick={() => onRemove(channel)}><Trash2 size={15} /> Eltávolítás</button>
      ) : (
        <button className="btn-primary" onClick={() => onAdd(channel)}><Plus size={15} /> Hozzáadás</button>
      )}
      <span className="sr-only">Ország: {country.toUpperCase()}</span>
    </div>
  );
}

export default function ChangesPage() {
  const [countries, setCountries] = useState<Country[]>([]);
  const [activeCodes, setActiveCodes] = useState<string[]>([]);
  const [countryCode, setCountryCode] = useState('');
  const [history, setHistory] = useState<CountryChanges | null>(null);
  const [selectedChannels, setSelectedChannels] = useState<SelectedChannel[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshSelected = useCallback(async () => {
    setSelectedChannels(await api.selected());
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([api.countries(), api.selected(), api.selectedCountries()])
      .then(async ([countryList, selectedList, countryPreference]) => {
        if (cancelled) return;
        setCountries(countryList);
        setSelectedChannels(selectedList);
        let selectedCodes = countryPreference.countries;
        if (!countryPreference.initialized) {
          const legacyCodes = readLegacySelectedCountries();
          if (legacyCodes.length > 0) selectedCodes = await api.saveSelectedCountries(legacyCodes);
        }
        clearLegacySelectedCountries();
        setActiveCodes(selectedCodes);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeCountries = useMemo(
    () => activeCodes.map((code) => countries.find((country) => country.code === code)).filter((country): country is Country => Boolean(country)),
    [activeCodes, countries],
  );

  useEffect(() => {
    if (activeCountries.length === 0) {
      setCountryCode('');
      setHistory(null);
      return;
    }
    if (!activeCountries.some((country) => country.code === countryCode)) {
      setCountryCode(activeCountries[0].code);
    }
  }, [activeCountries, countryCode]);

  useEffect(() => {
    if (!countryCode || !activeCodes.includes(countryCode)) return;
    let cancelled = false;
    setLoading(true);
    setHistory(null);
    const refresh = () => {
      void Promise.all([api.countryChanges(countryCode), api.selected()])
        .then(([result, selected]) => {
          if (!cancelled) {
            setHistory(result);
            setSelectedChannels(selected);
            setError(null);
          }
        })
        .catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause)); })
        .finally(() => { if (!cancelled) setLoading(false); });
    };
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [countryCode, activeCodes]);

  const isSelected = (channel: ChannelInfo) => selectedChannels.some(
    (item) => item.country === channel.country && item.sourceKey === channel.key,
  );

  const addChannel = async (channel: ChannelInfo) => {
    await api.addSelected(channel);
    await refreshSelected();
  };

  const removeChannel = async (channel: ChannelInfo) => {
    const selected = selectedChannels.find((item) => item.country === channel.country && item.sourceKey === channel.key);
    if (!selected) return;
    await api.removeSelected(selected.id);
    await refreshSelected();
  };

  const applyBatch = async (channels: ChannelInfo[], action: 'add' | 'remove') => {
    setBusy(true);
    setError(null);
    try {
      const pending = channels.filter((channel) => action === 'add' ? !isSelected(channel) : isSelected(channel));
      const results = await Promise.allSettled(pending.map(async (channel) => {
        if (action === 'add') {
          await api.addSelected(channel);
        } else {
          const selected = selectedChannels.find((item) => item.country === channel.country && item.sourceKey === channel.key);
          if (selected) await api.removeSelected(selected.id);
        }
      }));
      await refreshSelected();
      const failed = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
      if (failed) throw failed.reason;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const countryName = activeCountries.find((country) => country.code === countryCode)?.name ?? countryCode.toUpperCase();
  const changes = history?.changes ?? [];

  return (
    <div className="page changes-page">
      <div className="changes-heading">
        <div>
          <h1>Változások</h1>
          <p className="hint">Az aktív országok csatornalistáin történt módosítások.</p>
        </div>
        {activeCountries.length > 0 && (
          <label className="field changes-country-picker">
            Aktív ország
            <select value={countryCode} onChange={(event) => setCountryCode(event.target.value)}>
              {activeCountries.map((country) => <option key={country.code} value={country.code}>{country.flag} {country.name}</option>)}
            </select>
          </label>
        )}
      </div>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {activeCountries.length === 0 ? (
        <section className="card">
          <p className="hint">Nincs aktív ország kiválasztva.</p>
          <Link className="btn-primary changes-link" to="/channels">Országok kiválasztása</Link>
        </section>
      ) : (
        <section className="card changes-card">
          <div className="changes-card-heading">
            <h2>{countryName} · csatornaváltozások</h2>
            <span className="hint">Automatikus és kézi betöltések alapján.</span>
          </div>
          {history && (
            <p className="hint" role="status">
              {history.lastLoadedAt
                ? <>Utolsó listaellenőrzés: <strong>{formatDate(history.lastLoadedAt)}</strong> · {history.channelCount} csatorna a forráslistában.
                  {(!changes[0] || history.lastLoadedAt > changes[0].loadedAt) && <> A legutóbbi ellenőrzés nem hozott csatornaváltozást.</>}</>
                : 'Ehhez az országhoz még nem történt listabetöltés.'}
            </p>
          )}
          {loading ? <p className="hint">Változások betöltése…</p> : null}
          {!loading && changes.length === 0 && !error && <p className="hint">Nincs rögzített csatornaváltozás.</p>}
          {changes.map((change) => {
            const pendingAdditions = change.added.filter((channel) => !isSelected(channel));
            const pendingRemovals = change.removed.filter((channel) => isSelected(channel));
            return (
              <section className="load-change" key={`${change.loadedAt}-${change.added.length}-${change.removed.length}`}>
                <div className="load-change-heading">
                  <div>
                    <h3>{new Date(change.loadedAt).toLocaleString('hu-HU', {
                      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
                    })}</h3>
                    <span className="hint">+{change.added.length} megjelent · −{change.removed.length} eltűnt</span>
                  </div>
                  <div className="row wrap">
                    {change.added.length > 0 && <button className="btn-primary" onClick={() => void applyBatch(change.added, 'add')} disabled={busy || pendingAdditions.length === 0}>
                      <Plus size={15} /> Újak mind hozzáadása
                    </button>}
                    {change.removed.length > 0 && <button className="danger" onClick={() => void applyBatch(change.removed, 'remove')} disabled={busy || pendingRemovals.length === 0}>
                      <Trash2 size={15} /> Eltűntek eltávolítása
                    </button>}
                  </div>
                </div>
                <div className="change-groups">
                  {change.added.length > 0 && <div className="change-group">
                    <h3>Megjelent csatornák</h3>
                    <div className="chanlist">{change.added.map((channel) => (
                      <ChangeChannel key={`added-${channel.key}`} channel={channel} country={countryCode} selected={isSelected(channel)} onAdd={(item) => void addChannel(item).catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)))} onRemove={(item) => void removeChannel(item).catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)))} />
                    ))}</div>
                  </div>}
                  {change.removed.length > 0 && <div className="change-group">
                    <h3>Eltűnt csatornák</h3>
                    <div className="chanlist">{change.removed.map((channel) => (
                      <ChangeChannel key={`removed-${channel.key}`} channel={channel} country={countryCode} selected={isSelected(channel)} onAdd={(item) => void addChannel(item).catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)))} onRemove={(item) => void removeChannel(item).catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)))} />
                    ))}</div>
                  </div>}
                </div>
              </section>
            );
          })}
        </section>
      )}
    </div>
  );
}
