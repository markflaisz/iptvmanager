import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export type Db = Database.Database;
export type { Database };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS selected_channels (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  country        TEXT NOT NULL,
  source_key     TEXT NOT NULL,
  tvg_id         TEXT,
  name           TEXT NOT NULL,
  logo           TEXT,
  url            TEXT NOT NULL,
  group_title    TEXT,
  user_agent     TEXT,
  referrer       TEXT,
  vlc_opts       TEXT NOT NULL DEFAULT '[]',
  custom_name    TEXT,
  epg_id         TEXT,
  epg_ignored    INTEGER NOT NULL DEFAULT 0,
  logo_override  TEXT,
  active         INTEGER NOT NULL DEFAULT 1,
  last_validated TEXT,
  last_valid     INTEGER,
  sort_order     INTEGER NOT NULL DEFAULT 0,
  added_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_selected_unique ON selected_channels(source_key, url);

CREATE TABLE IF NOT EXISTS country_snapshots (
  country       TEXT PRIMARY KEY,
  channels_json TEXT NOT NULL,
  loaded_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS country_load_changes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  country     TEXT NOT NULL,
  loaded_at   TEXT NOT NULL,
  added_json  TEXT NOT NULL,
  removed_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_country_load_changes_country_time ON country_load_changes(country, loaded_at DESC);

CREATE TABLE IF NOT EXISTS epg_inventory (
  id           TEXT PRIMARY KEY,
  country      TEXT NOT NULL,
  display_name TEXT,
  icon         TEXT,
  programme_count INTEGER
);
CREATE INDEX IF NOT EXISTS idx_epg_inventory_country ON epg_inventory(country);
`;

export interface OpenDatabaseOptions {
  
  readOnly?: boolean;
}

export function openDatabase(dataDir: string, opts: OpenDatabaseOptions = {}): Db {
  if (!opts.readOnly) fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'app.db');
  const db = new Database(dbPath, opts.readOnly ? { readonly: true } : {});
  if (!opts.readOnly) {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.exec(SCHEMA);
    const epgColumns = db.prepare('PRAGMA table_info(epg_inventory)').all() as { name: string }[];
    if (!epgColumns.some((column) => column.name === 'programme_count')) {
      db.exec('ALTER TABLE epg_inventory ADD COLUMN programme_count INTEGER');
    }
    const columns = db.prepare('PRAGMA table_info(selected_channels)').all() as { name: string }[];
    if (!columns.some((column) => column.name === 'epg_ignored')) {
      db.exec('ALTER TABLE selected_channels ADD COLUMN epg_ignored INTEGER NOT NULL DEFAULT 0');
    }
    if (!columns.some((column) => column.name === 'sort_order')) {
      db.exec('ALTER TABLE selected_channels ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0');
      db.exec('UPDATE selected_channels SET sort_order = id WHERE sort_order = 0');
    }
  }
  if (opts.readOnly) return db;
  
  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)',
  );
  insertSetting.run('m3u_interval_hours', '12');
  insertSetting.run('epg_interval_hours', '12');
  insertSetting.run('server_ip_override', '');
  insertSetting.run('last_m3u_success', '');
  insertSetting.run('last_epg_success', '');
  insertSetting.run('last_error', '');
  insertSetting.run('last_error_at', '');
  return db;
}
