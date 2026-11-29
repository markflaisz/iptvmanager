import type { Db } from './database';



export interface EpgInventoryEntry {
  id: string;
  country: string;
  displayName: string | null;
  icon: string | null;
  programmeCount?: number | null;
}

export function replaceEpgInventory(db: Db, entries: EpgInventoryEntry[]): void {
  const tx = db.transaction((items: EpgInventoryEntry[]) => {
    db.prepare('DELETE FROM epg_inventory').run();
    const insert = db.prepare(
      'INSERT INTO epg_inventory (id, country, display_name, icon, programme_count) VALUES (?, ?, ?, ?, ?)',
    );
    for (const item of items) insert.run(item.id, item.country, item.displayName, item.icon, item.programmeCount ?? null);
  });
  tx(entries);
}


export function replaceEpgInventoryForCountries(
  db: Db,
  countries: string[],
  entries: EpgInventoryEntry[],
): void {
  const normalizedCountries = [...new Set(countries.map((country) => country.toUpperCase()))];
  const tx = db.transaction(() => {
    if (normalizedCountries.length > 0) {
      const placeholders = normalizedCountries.map(() => '?').join(', ');
      db.prepare(`DELETE FROM epg_inventory WHERE country IN (${placeholders})`).run(...normalizedCountries);
    }
    const insert = db.prepare(
      `INSERT INTO epg_inventory (id, country, display_name, icon, programme_count) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         country = excluded.country,
         display_name = excluded.display_name,
         icon = excluded.icon,
         programme_count = excluded.programme_count`,
    );
    for (const item of entries) insert.run(item.id, item.country, item.displayName, item.icon, item.programmeCount ?? null);
  });
  tx();
}

export function listEpgInventory(db: Db): EpgInventoryEntry[] {
  return db.prepare(
    'SELECT id, country, display_name AS displayName, icon, programme_count AS programmeCount FROM epg_inventory',
  ).all() as EpgInventoryEntry[];
}

export function listEpgIds(db: Db): string[] {
  const rows = db.prepare('SELECT id FROM epg_inventory ORDER BY id').all() as { id: string }[];
  return rows.map((r) => r.id);
}

export function epgIdExists(db: Db, id: string): boolean {
  return (
    (db.prepare('SELECT 1 FROM epg_inventory WHERE id = ?').get(id) as { 1: number } | undefined) !==
    undefined
  );
}

export function searchEpgIds(db: Db, query: string, limit = 20): EpgInventoryEntry[] {
  const like = `%${query.toLowerCase()}%`;
  const byId = db
    .prepare(
      `SELECT id, country, display_name AS displayName, icon FROM epg_inventory
       WHERE id LIKE ? ORDER BY id LIMIT ?`,
    )
    .all(like, limit) as EpgInventoryEntry[];
  if (byId.length >= limit) return byId;
  const byName = db
    .prepare(
      `SELECT id, country, display_name AS displayName, icon FROM epg_inventory
       WHERE display_name LIKE ? AND id NOT LIKE ?
       ORDER BY id LIMIT ?`,
    )
    .all(like, like, limit - byId.length) as EpgInventoryEntry[];
  return [...byId, ...byName];
}

export function countEpgIds(db: Db): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM epg_inventory').get() as { n: number };
  return row.n;
}
