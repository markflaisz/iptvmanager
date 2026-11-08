import { useEffect, useState } from 'react';
import { Lightbulb, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { EpgIdSuggestion, SelectedChannel } from '../../shared/types';
import { PROVIDER_ORDER } from './ChannelOrderEditor';

function comparable(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\b(hd|uhd|fhd|sd|4k)\b/g, '').replace(/[^a-z0-9]+/g, '').trim();
}

function providerDisplayKey(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('hu')
    .replace(/\b(hd|uhd|fhd|sd|4k)\b/g, '').replace(/\s+/g, ' ').trim();
}

export default function ChannelEditor({
  ch,
  onSave,
  onRemove,
}: {
  ch: SelectedChannel;
  onSave: (
    id: number,
    patch: { url?: string; customName?: string; epgId?: string; logoOverride?: string },
  ) => void;
  onRemove: (id: number) => void;
}) {
  const [name, setName] = useState(ch.customName ?? ch.name);
  const [url, setUrl] = useState(ch.url);
  const [epgId, setEpgId] = useState(ch.epgId ?? '');
  const [suggestions, setSuggestions] = useState<EpgIdSuggestion[] | null>(null);
  const [showSug, setShowSug] = useState(false);
  const [searching, setSearching] = useState(false);
  const [nameSuggestions, setNameSuggestions] = useState<Array<{ name: string; providers: string[] }> | null>(null);

  useEffect(() => setName(ch.customName ?? ch.name), [ch.customName, ch.name]);
  useEffect(() => setUrl(ch.url), [ch.url]);
  useEffect(() => setEpgId(ch.epgId ?? ''), [ch.epgId]);

  const searchSuggestions = async (q: string) => {
    if (!q.trim()) return;
    setSearching(true);
    try {
      let list = await api.epgSuggestions(q, ch.country, 6);
      if (list.length === 0) list = await api.epgSuggestions(q, undefined, 6);
      setSuggestions(list);
      setShowSug(true);
    } catch {
      setSuggestions([]);
      setShowSug(true);
    } finally {
      setSearching(false);
    }
  };

  const searchNameSuggestions = async () => {
    setSearching(true);
    try {
      const query = comparable(name);
      const seen = new Set<string>();
      const providerNames = Object.entries(PROVIDER_ORDER).flatMap(([provider, items]) =>
        items.map((name) => ({ name, provider })),
      );
      const matches = providerNames
        .map((candidate) => ({ name: candidate.name, providers: [candidate.provider] }))
        .map((candidate) => ({
          name: candidate.name.replace(/\s*\((?:hungary|magyarország)\)\s*/gi, ' ').replace(/\s+/g, ' ').trim(),
          providers: candidate.providers,
        }))
        .filter((candidate) => {
          const key = providerDisplayKey(candidate.name);
          if (seen.has(key) || (query && !key.includes(query))) return false;
          seen.add(key);
          return true;
        })
        .map((candidate) => ({
          ...candidate,
          providers: Object.entries(PROVIDER_ORDER)
            .filter(([, items]) => items.some((item) => providerDisplayKey(item) === providerDisplayKey(candidate.name)))
            .map(([provider]) => provider === 'one' ? 'One' : provider === 'upc' ? 'Direct One' : 'Telekom'),
        }))
        .slice(0, 8);
      setNameSuggestions(matches);
    } catch {
      setNameSuggestions([]);
    } finally {
      setSearching(false);
    }
  };

  const hasUnsavedHint =
    epgId.trim() !== '' && epgId !== (ch.epgId ?? '');

  return (
    <div className={`chanitem edit${ch.active === 0 ? ' muted' : ''}`}>
      <div className="channel-editor-summary">
        {ch.logo ? (
          <img src={ch.logoOverride || ch.logo || ''} alt="" loading="lazy" />
        ) : (
          <div className="no-logo" />
        )}
        <div className="channame">
          {ch.name} <span className="country-tag">{ch.country.toUpperCase()}</span>
        </div>
        <label className="field">
          Stream link
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onBlur={() => {
              if (url.trim() !== ch.url) onSave(ch.id, { url: url.trim() });
            }}
          />
        </label>
        <div className="chanmeta">
          Utolsó ellenőrzés:{' '}
          {ch.lastValidated ? new Date(ch.lastValidated).toLocaleString('hu-HU') : '—'}
          {ch.lastValid !== null && <> · {ch.lastValid === 1 ? 'élő ✔' : 'nem elérhető ✘'}</>}
        </div>
        <button className="danger editor-delete" onClick={() => onRemove(ch.id)}>
          <Trash2 size={14} /> Törlés
        </button>
      </div>
      <div className="channel-editor-fields">

        <label className="field">
          Megjelenítési név (M3U)
          <div className="row">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => {
                if (name !== (ch.customName ?? ch.name)) onSave(ch.id, { customName: name });
              }}
            />
            <button type="button" onClick={() => void searchNameSuggestions()} disabled={searching}>
              <Lightbulb size={14} /> {searching ? '…' : 'Tippelés'}
            </button>
          </div>
        </label>

        {nameSuggestions && (
          <div className="suggestions">
            {nameSuggestions.length === 0 && <span className="hint">Nincs csatornanév-javaslat.</span>}
            {nameSuggestions.map((suggestion) => (
              <button
                type="button"
                key={suggestion.name}
                onClick={() => {
                  setName(suggestion.name);
                  setNameSuggestions(null);
                  onSave(ch.id, { customName: suggestion.name });
                }}
              >
                {suggestion.name}
                {suggestion.providers.length > 0 && <span className="hint"> · {suggestion.providers.join(' · ')}</span>}
              </button>
            ))}
          </div>
        )}

        <label className="field">
          EPG ID
          <div className="row">
            <input
              type="text"
              value={epgId}
              placeholder={ch.tvgId ?? 'nincs'}
              onChange={(e) => setEpgId(e.target.value)}
              onBlur={() => {
                if (epgId !== (ch.epgId ?? '')) onSave(ch.id, { epgId });
              }}
            />
            <button type="button" onClick={() => searchSuggestions(name)} disabled={searching}>
              <Lightbulb size={14} />
              {searching ? '…' : 'Tippelés'}
            </button>
          </div>
        </label>

        {showSug && suggestions && (
          <div className="suggestions">
            {suggestions.length === 0 && <span className="hint">Nincs javaslat.</span>}
            {suggestions.map((s) => (
              <button
                type="button"
                key={s.id}
                onClick={() => {
                  setEpgId(s.id);
                  setShowSug(false);
                  onSave(ch.id, { epgId: s.id });
                }}
              >
                {s.id}
                {s.displayName ? ` — ${s.displayName}` : ''}
              </button>
            ))}
          </div>
        )}
        {hasUnsavedHint && (
          <div className="hint warn">
            Mentéskor a szerver ellenőrzi, hogy az EPG ID létezik-e az egyesített EPG-ben.
          </div>
        )}

      </div>
    </div>
  );
}
