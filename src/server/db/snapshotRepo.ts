import type { Db } from './database';
import type { ChannelInfo, CountryLoadChange, CountryChanges } from '../../shared/types';



export function getSnapshot(db: Db, country: string): ChannelInfo[] | null {
  const row = db.prepare('SELECT channels_json FROM country_snapshots WHERE country = ?').get(country) as
    | { channels_json: string }
    | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.channels_json) as ChannelInfo[];
  } catch {
    return null;
  }
}

export function getSnapshotLoadedAt(db: Db, country: string): string | null {
  const row = db.prepare('SELECT loaded_at FROM country_snapshots WHERE country = ?').get(country) as { loaded_at: string } | undefined;
  return row?.loaded_at ?? null;
}

export interface CountryDiff {
  added: ChannelInfo[];
  removed: ChannelInfo[];
}


export function diffSnapshots(previous: ChannelInfo[] | null, current: ChannelInfo[]): CountryDiff {
  const prevKeys = new Set((previous ?? []).map((c) => c.key));
  const currKeys = new Set(current.map((c) => c.key));
  const added = current.filter((c) => !prevKeys.has(c.key));
  const removed = (previous ?? []).filter((c) => !currKeys.has(c.key));
  return { added, removed };
}

export function saveSnapshot(db: Db, country: string, channels: ChannelInfo[]): CountryDiff {
  const diff = diffSnapshots(getSnapshot(db, country), channels);
  const loadedAt = new Date().toISOString();
  const save = db.transaction(() => {
    db.prepare(
      `INSERT INTO country_snapshots (country, channels_json, loaded_at) VALUES (?, ?, ?)
       ON CONFLICT(country) DO UPDATE SET channels_json = excluded.channels_json, loaded_at = excluded.loaded_at`,
    ).run(country, JSON.stringify(channels), loadedAt);
    if (diff.added.length || diff.removed.length) {
      db.prepare(
        'INSERT INTO country_load_changes (country, loaded_at, added_json, removed_json) VALUES (?, ?, ?, ?)',
      ).run(country, loadedAt, JSON.stringify(diff.added), JSON.stringify(diff.removed));
    }
  });
  save();
  return diff;
}

export function getSnapshotChanges(db: Db, country: string): CountryLoadChange[] {
  const rows = db.prepare(
    'SELECT loaded_at, added_json, removed_json FROM country_load_changes WHERE country = ? ORDER BY loaded_at DESC, id DESC',
  ).all(country) as { loaded_at: string; added_json: string; removed_json: string }[];
  return rows.map((row) => ({
    loadedAt: row.loaded_at,
    added: JSON.parse(row.added_json) as ChannelInfo[],
    removed: JSON.parse(row.removed_json) as ChannelInfo[],
  }));
}

export function getCountryChanges(db: Db, country: string): CountryChanges {
  const snapshot = db.prepare(
    'SELECT loaded_at, json_array_length(channels_json) AS channel_count FROM country_snapshots WHERE country = ?',
  ).get(country) as { loaded_at: string; channel_count: number } | undefined;
  return {
    lastLoadedAt: snapshot?.loaded_at ?? null,
    channelCount: snapshot?.channel_count ?? 0,
    changes: getSnapshotChanges(db, country),
  };
}
