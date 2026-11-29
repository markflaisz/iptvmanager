import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import Database from 'better-sqlite3';
import Fastify from 'fastify';
import type { ChannelInfo } from '../src/shared/types';
import { loadConfig } from '../src/server/config';
import { openDatabase } from '../src/server/db/database';
import { addSelected, listSelected, updateSelected } from '../src/server/db/channelsRepo';
import { listEpgInventory, replaceEpgInventory } from '../src/server/db/epgRepo';
import { getLastError, getLastSuccess, setSetting } from '../src/server/db/settingsRepo';
import { generateAll, generateEPG, generateM3U } from '../src/server/services/generator';
import { autoAssignEpgIds } from '../src/server/services/epgResolution';
import { registerChannelsRoutes } from '../src/server/routes/channels';
import { startCountryLoad, getJobStatus, getJobResult } from '../src/server/services/countryLoad';
import { getSnapshotLoadedAt, saveSnapshot } from '../src/server/db/snapshotRepo';
import { registerSelectedRoutes } from '../src/server/routes/selected';

function xml(ids: string[], noProgrammes: string[] = []): string {
  const date = (time: number) => new Date(time).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
  return `<tv><!--${'padding'.repeat(160)}-->${ids.map((id) =>
    `<channel id="${id}"><display-name>${id}</display-name></channel>`,
  ).join('')}${ids.filter((id) => !noProgrammes.includes(id)).map((id) =>
    `<programme channel="${id}" start="${date(Date.now() - 60000)}" stop="${date(Date.now() + 3600000)}"><title>Test</title></programme>`,
  ).join('')}</tv>`;
}

async function fixture(fn: (ctx: {
  dir: string;
  db: ReturnType<typeof openDatabase>;
  config: ReturnType<typeof loadConfig>;
  files: Map<string, string>;
  guides: Array<{ cou: string; url: string }>;
  add: (id: string | null, country?: string) => number;
}) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'epg-generation-'));
  const db = openDatabase(dir);
  const files = new Map<string, string>();
  const guides: Array<{ cou: string; url: string }> = [];
  const server = http.createServer((req, res) => {
    if (req.url === '/guides') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(guides));
    } else if (req.url?.startsWith('/countries/')) {
      const playlist = files.get(req.url);
      res.statusCode = playlist === '' ? 503 : 200;
      res.end(playlist ?? `#EXTM3U\n#EXTINF:-1 tvg-id="playlist-source-id",TV2\nhttp://${req.headers.host}/stream.m3u8\n`);
    } else if (req.url === '/stream.m3u8') {
      res.setHeader('Content-Type', 'application/x-mpegURL');
      res.end('#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\nsegment.ts\n');
    } else {
      const content = files.get(req.url ?? '');
      res.statusCode = content ? 200 : 503;
      res.end(content ? gzipSync(content) : 'unavailable');
    }
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    guides.push({ cou: 'Hungary', url: `${base}/hungary.xml` });
    setSetting(db, 'epg_guide_url', `${base}/guides`);
    setSetting(db, 'playlist_country_url_template', `${base}/countries/{code}.m3u`);
    const config = { ...loadConfig(), dataDir: dir, streamValidateTimeoutMs: 1000 };
    const add = (id: string | null, country = 'hu') => {
      const channel = addSelected(db, {
        key: `test:${listSelected(db).length}`, country, name: id || 'No EPG',
        tvgId: 'playlist-source-id', logo: null, groupTitle: null, userAgent: null,
        referrer: null, vlcOpts: [], valid: true, url: `${base}/stream.m3u8`,
      } satisfies ChannelInfo);
      updateSelected(db, channel.id, { epgId: id });
      return channel.id;
    };
    await fn({ dir, db, config, files, guides, add });
  } finally {
    db.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('generálás nem változtat ID-t; a külön gomb friss ID-t ment, utána az M3U és az EPG egyezik', async () => {
  await fixture(async ({ dir, db, config, files, add }) => {
    files.set('/hungary.xml.gz', xml(['HUTV2.hu']));
    const id = add('TV2 (HD).hu');
    const before = await generateEPG(db, config);
    assert.equal(before.ok, false);
    assert.equal(before.issues[0].state, 'missing');
    assert.equal(listSelected(db)[0].epgId, 'TV2 (HD).hu');
    assert.ok(!fs.readFileSync(path.join(dir, 'epg.xml'), 'utf8').includes('<programme'));
    const app = Fastify();
    registerSelectedRoutes(app, { db, config });
    try {
      const old = await app.inject({ method: 'PUT', url: `/api/selected/${id}`, payload: { epgId: 'TV2 (HD).hu' } });
      assert.equal(old.statusCode, 400);
      const assigned = await app.inject({ method: 'POST', url: '/api/selected/auto-epg' });
      assert.equal(assigned.statusCode, 200);
      assert.equal(assigned.json().updated[0].epgId, 'HUTV2.hu');
      assert.equal(listSelected(db)[0].epgId, 'HUTV2.hu');
      const repeat = await app.inject({ method: 'POST', url: '/api/selected/auto-epg' });
      assert.equal(repeat.json().updated.length, 0);
    } finally { await app.close(); }
    const result = await generateAll(db, config);
    assert.equal(result.m3u?.ok, true);
    assert.equal(result.epg?.ok, true);
    assert.deepEqual(result.epg.issues, []);
    assert.ok(fs.readFileSync(path.join(dir, 'iptv.m3u'), 'utf8').includes('tvg-id="HUTV2.hu"'));
    const out = fs.readFileSync(path.join(dir, 'epg.xml'), 'utf8');
    assert.ok(out.includes('<channel id="HUTV2.hu"'));
    assert.ok(out.includes('channel="HUTV2.hu"'));
    assert.ok(!out.includes('TV2 (HD).hu'));
    assert.ok(getLastSuccess(db, 'epg'));
  });
});

test('generálás és API: a bizonytalan, hiányzó, üres és beállítatlan EPG hibát jelez, M3U nem törli', async () => {
  await fixture(async ({ db, config, files, add }) => {
    files.set('/hungary.xml.gz', xml(['TV2.hu', 'HUTV2.hu', 'M1.hu'], ['M1.hu']));
    add('TV2 (HD).hu'); add('Removed.hu'); add('M1.hu'); add(null);
    const result = await generateAll(db, config);
    assert.equal(result.epg?.ok, false);
    assert.deepEqual(result.epg.issues.map((issue) => issue.state), ['missing', 'missing', 'no_programmes', 'unconfigured']);
    assert.equal(getLastSuccess(db, 'epg'), null);
    const assignment = autoAssignEpgIds(db);
    assert.equal(assignment.updated.length, 0);
    assert.equal(listSelected(db)[0].epgId, 'TV2 (HD).hu');
    const error = getLastError(db).message;
    assert.ok(error?.includes('4 csatornánál'));
    await generateM3U(db, config);
    assert.equal(getLastError(db).message, error);
    const app = Fastify();
    registerSelectedRoutes(app, { db, config });
    try {
      const response = await app.inject({ method: 'GET', url: '/api/selected' });
      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.json().map((ch: { epgStatus: { state: string } }) => ch.epgStatus.state), result.epg.issues.map((issue) => issue.state));
    } finally { await app.close(); }
  });
});

test('hozzárendelő gomb: üres ID név alapján kitölthető, meglévő kézi és inaktív hozzárendelés megmarad', async () => {
  await fixture(async ({ db, config, files, add }) => {
    files.set('/hungary.xml.gz', xml(['TV2.hu', 'HUM1.hu', 'M5.hu']));
    const existing = add('TV2.hu');
    const empty = add(null);
    updateSelected(db, empty, { customName: 'M1' });
    const inactive = add('M5 (HD).hu');
    updateSelected(db, inactive, { active: 0 });
    await generateEPG(db, config);
    const result = autoAssignEpgIds(db);
    assert.equal(result.updated.length, 1);
    assert.equal(result.updated[0].channelId, empty);
    const channels = listSelected(db);
    assert.equal(channels.find((channel) => channel.id === existing)?.epgId, 'TV2.hu');
    assert.equal(channels.find((channel) => channel.id === empty)?.epgId, 'HUM1.hu');
    assert.equal(channels.find((channel) => channel.id === inactive)?.epgId, 'M5 (HD).hu');
  });
});

test('EPG mellőzés: API mentés, generálás és hozzárendelés kihagyja, visszaállítás újra hibát jelez', async () => {
  await fixture(async ({ dir, db, config, files, add }) => {
    files.set('/hungary.xml.gz', xml(['TV2.hu', 'M1.hu'], ['M1.hu']));
    const ids = [add('TV2 (HD).hu'), add(null), add('M1.hu')];
    const before = await generateEPG(db, config);
    assert.equal(before.ok, false);
    assert.equal(before.issues.length, 3);
    const app = Fastify();
    registerSelectedRoutes(app, { db, config });
    try {
      const invalid = await app.inject({ method: 'PUT', url: `/api/selected/${ids[0]}`, payload: { epgIgnored: 'false' } });
      assert.equal(invalid.statusCode, 400);
      assert.equal(listSelected(db)[0].epgIgnored, false);
      for (const id of ids) {
        const saved = await app.inject({ method: 'PUT', url: `/api/selected/${id}`, payload: { epgIgnored: true } });
        assert.equal(saved.statusCode, 200);
        assert.equal(saved.json().epgIgnored, true);
      }
      const persisted = new Database(path.join(dir, 'app.db'), { readonly: true });
      try {
        const row = persisted.prepare('SELECT COUNT(*) AS count FROM selected_channels WHERE epg_ignored = 1 AND active = 1').get() as { count: number };
        assert.equal(row.count, 3);
      } finally { persisted.close(); }
      const selected = await app.inject({ method: 'GET', url: '/api/selected' });
      assert.deepEqual(selected.json().map((ch: { epgStatus: { state: string } }) => ch.epgStatus.state), ['ignored', 'ignored', 'ignored']);
      const assignment = await app.inject({ method: 'POST', url: '/api/selected/auto-epg' });
      assert.deepEqual(assignment.json(), { updated: [], unresolved: [], unchanged: 3 });
      assert.equal(listSelected(db)[0].epgId, 'TV2 (HD).hu');
      const generated = await generateAll(db, config);
      assert.equal(generated.epg?.ok, true);
      assert.deepEqual(generated.epg.issues, []);
      assert.deepEqual(generated.epg.warnings, []);
      assert.ok(getLastSuccess(db, 'epg'));
      assert.equal(getLastError(db).message, null);
      assert.equal(generated.m3u?.channelCount, 3);
      assert.equal(listSelected(db).length, 3);
      const restored = await app.inject({ method: 'PUT', url: `/api/selected/${ids[0]}`, payload: { epgIgnored: false } });
      assert.equal(restored.statusCode, 200);
      assert.equal(restored.json().epgIgnored, false);
      const after = await generateEPG(db, config);
      assert.equal(after.ok, false);
      assert.equal(after.issues.length, 1);
      assert.equal(after.issues[0].channelId, ids[0]);
    } finally { await app.close(); }
  });
});

test('EPG mellőzés migráció: régi csatornák alapból ellenőrzöttek, mentett mellőzés újranyitás után megmarad', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'epg-ignore-migration-'));
  try {
    const initial = openDatabase(dir);
    const channel = addSelected(initial, {
      key: 'legacy', country: 'hu', name: 'Legacy', tvgId: null, logo: null,
      url: 'http://localhost/stream.m3u8', groupTitle: null, userAgent: null,
      referrer: null, vlcOpts: [], valid: true,
    });
    initial.exec('ALTER TABLE selected_channels DROP COLUMN epg_ignored');
    initial.close();
    const migrated = openDatabase(dir);
    assert.equal(listSelected(migrated)[0].epgIgnored, false);
    updateSelected(migrated, channel.id, { epgIgnored: true });
    updateSelected(migrated, channel.id, { customName: 'Updated' });
    migrated.close();
    const reopened = openDatabase(dir);
    assert.equal(listSelected(reopened)[0].epgIgnored, true);
    assert.equal(listSelected(reopened)[0].customName, 'Updated');
    reopened.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('generálás: hiányos országforrás nem törli a korábbi és más országok indexét', async () => {
  await fixture(async ({ db, config, files, guides, add }) => {
    const base = new URL(guides[0].url).origin;
    guides[0].cou = 'Hungary 1';
    guides.push({ cou: 'Hungary 2', url: `${base}/missing.xml` }, { cou: 'Germany', url: `${base}/germany.xml` });
    files.set('/hungary.xml.gz', xml(['HUTV2.hu']));
    files.set('/germany.xml.gz', xml(['Deluxe.de']));
    add('TV2 (HD).hu'); add('Deluxe.de', 'de');
    replaceEpgInventory(db, [
      { id: 'Old.hu', country: 'HU', displayName: 'Old', icon: null },
      { id: 'Old.de', country: 'DE', displayName: 'Old', icon: null },
      { id: 'Keep.at', country: 'AT', displayName: 'Keep', icon: null },
    ]);
    const result = await generateEPG(db, config);
    assert.equal(result.ok, false);
    assert.deepEqual(result.countries, ['DE']);
    assert.equal(result.skippedCountries[0].code, 'hu');
    assert.deepEqual(listEpgInventory(db).map((entry) => entry.id).sort(), ['Deluxe.de', 'Keep.at', 'Old.hu']);
    assert.ok(getLastError(db).message?.includes('HU'));
  });
});

test('generálás: régi cache használata figyelmeztetést ad, a korábbi sikerdátum megmarad', async () => {
  await fixture(async ({ db, config, files, add }) => {
    files.set('/hungary.xml.gz', xml(['TV2.hu']));
    add('TV2.hu');
    assert.equal((await generateEPG(db, config)).ok, true);
    const success = getLastSuccess(db, 'epg');
    files.clear();
    const cached = await generateEPG(db, config);
    assert.equal(cached.ok, false);
    assert.ok(cached.warnings.some((message) => message.includes('korábbi műsorújság')));
    assert.equal(getLastSuccess(db, 'epg'), success);
    assert.ok(getLastError(db).message);
  });
});

test('generálás: a guide lista is frissül, az eltűnt ID-ket többé nem lehet menteni vagy kiválasztani', async () => {
  await fixture(async ({ db, config, files, guides, add }) => {
    const id = add('TV2.hu');
    files.set('/hungary.xml.gz', xml(['TV2.hu']));
    assert.equal((await generateEPG(db, config)).ok, true);
    guides[0].url = new URL('/new-hungary.xml', guides[0].url).toString();
    files.set('/new-hungary.xml.gz', xml(['HUTV2.hu']));
    const result = await generateEPG(db, config);
    assert.equal(result.ok, false);
    assert.equal(result.issues[0].state, 'missing');
    assert.deepEqual(listEpgInventory(db).map((entry) => entry.id), ['HUTV2.hu']);
    const app = Fastify();
    registerSelectedRoutes(app, { db, config });
    try {
      assert.equal((await app.inject({ method: 'PUT', url: `/api/selected/${id}`, payload: { epgId: 'TV2.hu' } })).statusCode, 400);
      assert.equal((await app.inject({ method: 'PUT', url: `/api/selected/${id}`, payload: { epgId: 'HUTV2.hu' } })).statusCode, 200);
    } finally { await app.close(); }
  });
});

test('ütemezett M3U: aktív csatornák forráslistája és dátuma is frissül, régi memóriabeli eredmény nem írja felül', async () => {
  await fixture(async ({ db, config, files, add }) => {
    files.set('/hungary.xml.gz', xml(['TV2.hu']));
    add('TV2.hu');
    startCountryLoad(config, db, 'hu', true);
    const timeout = Date.now() + 5000;
    while (getJobStatus('hu')?.state === 'running' && Date.now() < timeout) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(getJobStatus('hu')?.state, 'done');
    const previous = getJobResult('hu')?.loadedAt;
    assert.ok(previous);
    const result = await generateM3U(db, config);
    assert.equal(result.ok, true);
    const refreshed = getSnapshotLoadedAt(db, 'hu');
    assert.ok(refreshed && refreshed > previous);
    const app = Fastify();
    registerChannelsRoutes(app, { db, config });
    try {
      const response = await app.inject({ method: 'GET', url: '/api/countries/hu/load/result' });
      assert.equal(response.statusCode, 200);
      assert.equal(response.json().loadedAt, refreshed);
      assert.equal(response.json().channels.length, 1);
    } finally { await app.close(); }
  });
});

test('automatikus M3U + EPG: a Változások API kézi betöltés nélkül a friss forráslistát és eltéréseit adja vissza', async () => {
  await fixture(async ({ db, config, files, add }) => {
    files.set('/hungary.xml.gz', xml(['TV2.hu']));
    add('TV2.hu');
    const stream = listSelected(db)[0].url;
    const channel = (id: string): ChannelInfo => ({
      key: id, tvgId: id, name: id, country: 'hu', url: stream, logo: null,
      groupTitle: null, userAgent: null, referrer: null, vlcOpts: [], valid: false,
    });
    const app = Fastify();
    registerChannelsRoutes(app, { db, config });
    const history = async () => {
      const response = await app.inject({ method: 'GET', url: '/api/countries/hu/changes' });
      assert.equal(response.statusCode, 200);
      return response.json();
    };
    try {
      assert.deepEqual(await history(), { lastLoadedAt: null, channelCount: 0, changes: [] });
      saveSnapshot(db, 'hu', [channel('Keep.hu'), channel('Removed.hu')]);
      const baseline = await history();
      const playlist = (ids: string[]) => '#EXTM3U\n' + ids.map((id) =>
        `#EXTINF:-1 tvg-id="${id}",${id}\n${stream}\n`,
      ).join('');
      files.set('/countries/hu.m3u', playlist(['Keep.hu', 'New.hu']));
      const generated = await generateAll(db, config);
      assert.equal(generated.m3u?.ok, true);
      assert.equal(generated.epg?.ok, true);
      const updated = await history();
      assert.equal(updated.channelCount, 2);
      assert.ok(updated.lastLoadedAt > baseline.lastLoadedAt);
      assert.equal(updated.lastLoadedAt, updated.changes[0].loadedAt);
      assert.deepEqual(updated.changes[0].added.map((ch: ChannelInfo) => ch.key), ['New.hu']);
      assert.deepEqual(updated.changes[0].removed.map((ch: ChannelInfo) => ch.key), ['Removed.hu']);
      // An identical scheduled download advances the check time, preserving the last actual change.
      await generateM3U(db, config);
      const unchanged = await history();
      assert.ok(unchanged.lastLoadedAt > updated.lastLoadedAt);
      assert.deepEqual(unchanged.changes, updated.changes);
      // A failed download cannot advance the snapshot or erase its history.
      files.set('/countries/hu.m3u', '');
      await generateM3U(db, config);
      assert.deepEqual(await history(), unchanged);
      // Existing clients can still read the original history endpoint.
      const legacy = await app.inject({ method: 'GET', url: '/api/countries/hu/load/changes' });
      assert.deepEqual(legacy.json(), unchanged.changes);
    } finally { await app.close(); }
  });
});

test('adatbázis migráció: a korábbi EPG index megmarad, az új oszlop ismételt megnyitáskor is működik', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'epg-migration-'));
  try {
    const legacy = new Database(path.join(dir, 'app.db'));
    legacy.exec("CREATE TABLE epg_inventory (id TEXT PRIMARY KEY, country TEXT NOT NULL, display_name TEXT, icon TEXT); INSERT INTO epg_inventory VALUES ('TV2.hu', 'HU', 'TV2', NULL)");
    legacy.close();
    const db = openDatabase(dir);
    assert.deepEqual(listEpgInventory(db), [{ id: 'TV2.hu', country: 'HU', displayName: 'TV2', icon: null, programmeCount: null }]);
    db.close();
    const reopened = openDatabase(dir);
    assert.equal(listEpgInventory(reopened).length, 1);
    reopened.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
