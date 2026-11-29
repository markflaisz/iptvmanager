import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { XMLParser } from 'fast-xml-parser';
import type { SelectedChannel } from '../src/shared/types';
import type { EpgInventoryEntry } from '../src/server/db/epgRepo';
import { epgNameKey, findEpgCandidates, checkChannelEpg } from '../src/server/services/epgResolution';
import { collectEpgData, inventoryWithProgrammeCounts, mergeEpgs } from '../src/server/services/epgService';

function selected(epgId: string | null, country = 'hu'): SelectedChannel {
  return { id: 1, name: 'TV2', customName: null, epgId, country } as SelectedChannel;
}

function entry(id: string, displayName: string, country = 'HU', programmeCount = 1): EpgInventoryEntry {
  return { id, displayName, country, icon: null, programmeCount };
}

test('EPG átnevezés: HU előtag, HD, ékezet és szóköz eltérése kezelhető', () => {
  for (const [oldId, newId, name] of [
    ['TV2 (HD).hu', 'HUTV2.hu', 'HU - TV2.hu'],
    ['M1 (HD).hu', 'HUM1.hu', 'HU - m1.hu'],
    ['AXN Crime (HD).hu', 'AXNCrime.hu', 'AXN Crime.hu'],
    ['Spíler1 TV (HD).hu', 'Spiler1TV.hu', 'Spíler1 TV.hu'],
    ['film+ (HD).hu', 'HUFilmPlus.hu', 'HU - Film+.hu'],
  ]) {
    const status = checkChannelEpg(selected(oldId), [entry(newId, name)]);
    assert.equal(status.state, 'missing', oldId);
    assert.deepEqual(findEpgCandidates(selected(oldId), [entry(newId, name)]).map((candidate) => candidate.id), [newId]);
  }
  assert.notEqual(epgNameKey('Film.hu', 'hu'), epgNameKey('Film+.hu', 'hu'));
  assert.notEqual(epgNameKey('Sport 1.hu', 'hu'), epgNameKey('Sport 2.hu', 'hu'));
  assert.notEqual(epgNameKey('AXN.hu', 'hu'), epgNameKey('AXN Crime.hu', 'hu'));
});

test('EPG: meglévő ID elsőbbsége, bizonytalan és külföldi találatok nem cserélhetők automatikusan', () => {
  const inventory = [entry('TV2.hu', 'TV2'), entry('HUTV2.hu', 'HU - TV2'), entry('TV2.de', 'TV2', 'DE')];
  assert.equal(checkChannelEpg(selected('TV2.hu'), inventory).state, 'ok');
  const ambiguous = checkChannelEpg(selected('TV2 (HD).hu'), inventory);
  assert.equal(ambiguous.state, 'missing');
  assert.deepEqual(ambiguous.candidates, ['TV2.hu', 'HUTV2.hu']);
  assert.equal(checkChannelEpg(selected('TV2 (HD).de'), inventory).state, 'missing');
  assert.equal(checkChannelEpg(selected('TV2.de'), inventory).state, 'ok');
  assert.equal(checkChannelEpg(selected('Missing.hu'), inventory).state, 'missing');
  assert.equal(checkChannelEpg(selected(null), inventory).state, 'unconfigured');
  assert.equal(checkChannelEpg(selected('TV2.hu'), []).state, 'unknown');
  assert.equal(checkChannelEpg(selected('TV2.hu'), [entry('TV2.hu', 'TV2', 'HU', 0)]).state, 'no_programmes');
});

test('EPG: régi ID-ra nem kerül át automatikusan műsor, az XML attribútumok helyesen olvashatók', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'epg-alias-'));
  try {
    const file = path.join(dir, 'source.xml');
    const output = path.join(dir, 'output.xml');
    const oldId = 'Fishing & Hunting (HD).hu';
    fs.writeFileSync(file, `<tv>
      <channel id='HUFishingAndHunting.hu'><display-name>HU - Fishing &amp; Hunting.hu</display-name></channel>
      <channel id="Other.hu"><display-name>Other</display-name></channel>
      <programme channel='HUFishingAndHunting.hu' start='20261117120000 +0000' stop='20261117130000 +0000'><title>Test &amp; show</title></programme>
      <programme channel="Other.hu" start="20261117120000 +0000"><title>Excluded</title></programme>
      </tv>`);
    const sources = [{ countryCode: 'HU', filePath: file }];
    const inventory = inventoryWithProgrammeCounts(await collectEpgData(sources));
    const status = checkChannelEpg(selected(oldId), inventory);
    assert.equal(status.state, 'missing');
    const result = await mergeEpgs(sources, output, new Set([oldId, 'HUFishingAndHunting.hu']));
    const xml = new XMLParser({ ignoreAttributes: false }).parse(fs.readFileSync(output, 'utf8'));
    assert.equal(xml.tv.channel['@_id'], 'HUFishingAndHunting.hu');
    assert.equal(xml.tv.programme['@_channel'], 'HUFishingAndHunting.hu');
    assert.equal(result.programmeCounts.get('HUFishingAndHunting.hu'), 1);
    assert.equal(result.programmeCounts.get('Other.hu'), 1);
    assert.ok(!fs.readFileSync(output, 'utf8').includes('Excluded'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('EPG: csak az időablakba eső programme számít műsoradatnak, az index teljes marad', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'epg-counts-'));
  try {
    const file = path.join(dir, 'source.xml');
    fs.writeFileSync(file, `<tv>
      <channel id="TV2.hu"><display-name>TV2</display-name></channel>
      <channel id="M1.hu"><display-name>M1</display-name></channel>
      <programme channel="TV2.hu" start="20261116090000 +0000" stop="20261116100000 +0000"><title>Old</title></programme>
      <programme channel="M1.hu" start="20261117120000 +0100" stop="20261117130000 +0100"><title>Current</title></programme>
      <programme channel="TV2.hu" start="20261119090000 +0000" stop="20261119100000 +0000"><title>Future</title></programme>
      </tv>`);
    const data = await collectEpgData([{ countryCode: 'HU', filePath: file }], {
      start: Date.parse('2026-11-17T00:00:00Z'), end: Date.parse('2026-11-18T00:00:00Z'),
    });
    const inventory = inventoryWithProgrammeCounts(data);
    assert.equal(inventory.length, 2);
    assert.equal(checkChannelEpg(selected('TV2.hu'), inventory).state, 'no_programmes');
    assert.equal(checkChannelEpg(selected('M1.hu'), inventory).state, 'ok');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
