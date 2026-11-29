import type { Db } from './database';
import type { ChannelInfo, SelectedChannel } from '../../shared/types';



interface SelectedRow {
  id: number;
  country: string;
  source_key: string;
  tvg_id: string | null;
  name: string;
  logo: string | null;
  url: string;
  group_title: string | null;
  user_agent: string | null;
  referrer: string | null;
  vlc_opts: string;
  custom_name: string | null;
  epg_id: string | null;
  epg_ignored: number;
  logo_override: string | null;
  active: number;
  last_validated: string | null;
  last_valid: number | null;
  sort_order: number;
  added_at: string;
}

function mapRow(row: SelectedRow): SelectedChannel {
  let vlcOpts: string[] = [];
  try {
    vlcOpts = JSON.parse(row.vlc_opts) as string[];
  } catch {
    vlcOpts = [];
  }
  return {
    id: row.id,
    country: row.country,
    sourceKey: row.source_key,
    tvgId: row.tvg_id,
    name: row.name,
    logo: row.logo,
    url: row.url,
    groupTitle: row.group_title,
    userAgent: row.user_agent,
    referrer: row.referrer,
    vlcOpts,
    customName: row.custom_name,
    epgId: row.epg_id,
    epgIgnored: row.epg_ignored === 1,
    logoOverride: row.logo_override,
    active: row.active,
    lastValidated: row.last_validated,
    lastValid: row.last_valid,
    addedAt: row.added_at,
    sortOrder: row.sort_order,
  };
}

const SELECT_COLUMNS = `id, country, source_key, tvg_id, name, logo, url, group_title,
  user_agent, referrer, vlc_opts, custom_name, epg_id, epg_ignored, logo_override,
  active, last_validated, last_valid, sort_order, added_at`;

export function listSelected(db: Db, onlyActive = false): SelectedChannel[] {
  const sql = onlyActive
    ? `SELECT ${SELECT_COLUMNS} FROM selected_channels WHERE active = 1 ORDER BY sort_order, id`
    : `SELECT ${SELECT_COLUMNS} FROM selected_channels ORDER BY sort_order, id`;
  return (db.prepare(sql).all() as SelectedRow[]).map(mapRow);
}

export function getSelected(db: Db, id: number): SelectedChannel | null {
  const row = db.prepare(`SELECT ${SELECT_COLUMNS} FROM selected_channels WHERE id = ?`).get(id) as
    | SelectedRow
    | undefined;
  return row ? mapRow(row) : null;
}

export function addSelected(db: Db, ch: ChannelInfo): SelectedChannel {
  const vlcOpts = JSON.stringify(
    (Array.isArray(ch.vlcOpts) ? ch.vlcOpts : []).filter((o) => typeof o === 'string' && !o.startsWith('http-')),
  );
  const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS value FROM selected_channels').get() as { value: number }).value;
  const info = db
    .prepare(
      `INSERT INTO selected_channels
         (country, source_key, tvg_id, name, logo, url, group_title, user_agent, referrer, vlc_opts, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(source_key, url) DO UPDATE SET active = 1`,
    )
    .run(
      ch.country,
      ch.key,
      ch.tvgId,
      ch.name,
      ch.logo,
      ch.url,
      ch.groupTitle,
      ch.userAgent,
      ch.referrer,
      vlcOpts,
      maxOrder + 1,
    );
  const id = Number(info.lastInsertRowid);
  const row = db.prepare(`SELECT ${SELECT_COLUMNS} FROM selected_channels WHERE id = ?`).get(id) as
    | SelectedRow
    | undefined;
  if (!row) {
    
    const existing = db
      .prepare(`SELECT ${SELECT_COLUMNS} FROM selected_channels WHERE source_key = ? AND url = ?`)
      .get(ch.key, ch.url) as SelectedRow;
    return mapRow(existing);
  }
  return mapRow(row);
}

export function reorderSelected(db: Db, ids: number[]): void {
  const uniqueIds = [...new Set(ids)];
  const update = db.prepare('UPDATE selected_channels SET sort_order = ? WHERE id = ? AND active = 1');
  const tx = db.transaction(() => {
    uniqueIds.forEach((id, index) => update.run(index, id));
  });
  tx();
}

export interface UpdateSelectedPatch {
  url?: string;
  customName?: string | null;
  epgId?: string | null;
  epgIgnored?: boolean;
  logoOverride?: string | null;
  active?: number;
  lastValidated?: string | null;
  lastValid?: number | null;
}

export function updateSelected(db: Db, id: number, patch: UpdateSelectedPatch): void {
  const current = getSelected(db, id);
  if (!current) throw new Error(`A(z) ${id} azonosítójú csatorna nem létezik`);
  db.prepare(
    `UPDATE selected_channels SET
       url = ?, custom_name = ?, epg_id = ?, epg_ignored = ?, logo_override = ?, active = ?,
       last_validated = ?, last_valid = ?
     WHERE id = ?`,
  ).run(
    patch.url !== undefined ? patch.url : current.url,
    patch.customName !== undefined ? patch.customName : current.customName,
    patch.epgId !== undefined ? patch.epgId : current.epgId,
    (patch.epgIgnored !== undefined ? patch.epgIgnored : current.epgIgnored) ? 1 : 0,
    patch.logoOverride !== undefined ? patch.logoOverride : current.logoOverride,
    patch.active !== undefined ? patch.active : current.active,
    patch.lastValidated !== undefined
      ? patch.lastValidated
      : patch.url !== undefined
        ? null
        : current.lastValidated,
    patch.lastValid !== undefined ? patch.lastValid : patch.url !== undefined ? null : current.lastValid,
    id,
  );
}

export function removeSelected(db: Db, id: number): void {
  db.prepare('DELETE FROM selected_channels WHERE id = ?').run(id);
}

export function replaceDeadSelectedUrl(db: Db, sourceKey: string, url: string): boolean {
  const result = db.prepare(
    `UPDATE selected_channels
     SET url = ?, last_validated = ?, last_valid = 1
     WHERE source_key = ? AND last_valid = 0 AND url <> ?`,
  ).run(url, new Date().toISOString(), sourceKey, url);
  return result.changes > 0;
}

export function countSelected(db: Db): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM selected_channels WHERE active = 1').get() as {
    n: number;
  };
  return row.n;
}
