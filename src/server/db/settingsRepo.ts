import type { Db } from './database';
import { DEFAULT_SOURCE_URLS, type Settings } from '../../shared/types';



export interface SettingsRow {
  key: string;
  value: string;
}

export function getSetting(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : null;
}

export function setSetting(db: Db, key: string, value: string): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value);
}

export function getSettings(db: Db): Settings {
  const parseHours = (v: string | null, fallback: number): number => {
    if (!v) return fallback;
    const n = Number.parseFloat(v);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  return {
    serverIpOverride: getSetting(db, 'server_ip_override') || null,
    m3uIntervalHours: parseHours(getSetting(db, 'm3u_interval_hours'), 12),
    epgIntervalHours: parseHours(getSetting(db, 'epg_interval_hours'), 12),
    epgPastDays: parseHours(getSetting(db, 'epg_past_days'), 0),
    epgFutureDays: parseHours(getSetting(db, 'epg_future_days'), 3),
    playlistIndexUrl: getSetting(db, 'playlist_index_url') || DEFAULT_SOURCE_URLS.playlistIndexUrl,
    playlistCountryUrlTemplate:
      getSetting(db, 'playlist_country_url_template') || DEFAULT_SOURCE_URLS.playlistCountryUrlTemplate,
    playlistApiUrl: getSetting(db, 'playlist_api_url') || DEFAULT_SOURCE_URLS.playlistApiUrl,
    epgGuideUrl: getSetting(db, 'epg_guide_url') || DEFAULT_SOURCE_URLS.epgGuideUrl,
  };
}

export function saveSettings(db: Db, settings: Settings): void {
  setSetting(db, 'server_ip_override', settings.serverIpOverride ?? '');
  setSetting(db, 'm3u_interval_hours', String(settings.m3uIntervalHours));
  setSetting(db, 'epg_interval_hours', String(settings.epgIntervalHours));
  setSetting(db, 'epg_past_days', String(settings.epgPastDays));
  setSetting(db, 'epg_future_days', String(settings.epgFutureDays));
  setSetting(db, 'playlist_index_url', settings.playlistIndexUrl);
  setSetting(db, 'playlist_country_url_template', settings.playlistCountryUrlTemplate);
  setSetting(db, 'playlist_api_url', settings.playlistApiUrl);
  setSetting(db, 'epg_guide_url', settings.epgGuideUrl);
}

export function setLastSuccess(db: Db, kind: 'm3u' | 'epg', iso: string): void {
  setSetting(db, kind === 'm3u' ? 'last_m3u_success' : 'last_epg_success', iso);
}

export function getLastSuccess(db: Db, kind: 'm3u' | 'epg'): string | null {
  const v = getSetting(db, kind === 'm3u' ? 'last_m3u_success' : 'last_epg_success');
  return v ? v : null;
}

export function setLastError(db: Db, message: string | null): void {
  setSetting(db, 'last_error', message ?? '');
  setSetting(db, 'last_error_at', message ? new Date().toISOString() : '');
}

export function setGenerationError(db: Db, kind: 'm3u' | 'epg', message: string | null): void {
  setSetting(db, `generation_error_${kind}`, message ?? '');
  const messages = ['m3u', 'epg'].map((key) => getSetting(db, `generation_error_${key}`)).filter(Boolean);
  setLastError(db, messages.length ? messages.join(' · ') : null);
}

export function getLastError(db: Db): { message: string | null; at: string | null } {
  const message = getSetting(db, 'last_error') || null;
  const at = getSetting(db, 'last_error_at') || null;
  return { message, at };
}
