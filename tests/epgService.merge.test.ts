import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { mergeEpgs } from '../src/server/services/epgService';

/**
 * Regressziós tesztek az EPG egyesítéshez (mergeEpgs).
 *
 * A korábban észlelt hibák, amiket ezek a tesztek fednek le:
 * 1. A szűrt merge csak az allowedIds-ben szereplő csatornák
 *    `<channel>` és `<programme>` elemeit írhatja a kimenetre.
 * 2. Chunk-határ hiba: ha egy 64 KB-os olvasási darab pont a
 *    `<programme` nyitótag nevében ér véget (pl. `...<pro`), a korábbi
 *    implementáció a félbevágott taget és a hozzá tartozó programme-ot
 *    nyersen, szűrés nélkül írta ki - idegen csatornák programjai
 *    szivárogtak be a szűrt epg.xml-be.
 */

const HEADER = '<?xml version="1.0" encoding="UTF-8"?>\n<tv generator-info-name="test">\n';

function prog(id: string, start: string, title: string): string {
  return (
    `  <programme start="${start} +0000" stop="${start} +0000" channel="${id}">\n` +
    `    <title lang="hu">${title}</title>\n` +
    `  </programme>\n`
  );
}

function channel(id: string, name: string): string {
  return (
    `  <channel id="${id}">\n` +
    `    <display-name>${name}</display-name>\n` +
    `  </channel>\n`
  );
}

async function runMerge(xml: string, allowedIds: string[]): Promise<string> {
  const { out } = await runMergeFull(xml, allowedIds);
  return out;
}

async function runMergeFull(
  xml: string,
  allowedIds: string[],
): Promise<{ out: string; result: Awaited<ReturnType<typeof mergeEpgs>> }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'epg-merge-test-'));
  const srcFile = path.join(dir, 'xx.xml');
  const outFile = path.join(dir, 'out.xml');
  fs.writeFileSync(srcFile, xml, 'utf8');
  try {
    const result = await mergeEpgs(
      [{ countryCode: 'XX', filePath: srcFile }],
      outFile,
      new Set(allowedIds),
    );
    return { out: fs.readFileSync(outFile, 'utf8'), result };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('mergeEpgs: csak az engedélyezett csatorna channel + programme elemei kerülnek a kimenetre', async () => {
  const xml =
    HEADER +
    channel('A.ch', 'A csatorna') +
    channel('B.ch', 'B csatorna') +
    prog('A.ch', '20260901090000', 'A műsor 1') +
    prog('B.ch', '20260901090000', 'B műsor 1') +
    prog('A.ch', '20260901100000', 'A műsor 2') +
    '</tv>\n';

  const out = await runMerge(xml, ['A.ch']);

  assert.equal((out.match(/<channel\b/g) || []).length, 1, 'csak 1 channel blokk');
  assert.ok(out.includes('<channel id="A.ch"'), 'az A.ch channel blokk bent van');
  assert.ok(!out.includes('B.ch'), 'B.ch semmilyen formában nem szerepelhet');
  assert.equal((out.match(/<programme\b/g) || []).length, 2, 'az A.ch 2 programme-ja bent van');
  assert.ok(out.includes('A műsor 1') && out.includes('A műsor 2'));
  assert.ok(!out.includes('B műsor 1'));
  assert.ok(out.trimEnd().endsWith('</tv>'), 'a kimenet </tv>-vel zárul');
});

test('mergeEpgs: chunk-határon félbevágott <programme nyitótag nem szivárog át', async () => {
  // Az olvasó 64 KB-os darabokban olvas. Az 'Evil.ch' programme nyitótagjének
  // `<`-jét a 65536 bájtos határ elé helyezzük úgy, hogy a tag neve a határ
  // túloldalán folytatódjon: `<` pozíció = 65536 - k, k = 1..9 ("programme").
  for (let k = 1; k <= 9; k++) {
    const evilOpenOffset = 65536 - k;
    const padLen = evilOpenOffset - HEADER.length;
    assert.ok(padLen > 0, 'a fejlécnek rövidebbnek kell lennie 64 KB-nál');

    const evil =
      `<programme start="20260901090000 +0000" stop="20260901093000 +0000" channel="Evil.ch">\n` +
      `    <title lang="hu">Titkos műsor</title>\n` +
      `  </programme>\n`;
    const good = prog('A.ch', '20260901100000', 'Jó műsor');

    const xml = HEADER + 'x'.repeat(padLen) + evil + good + '</tv>\n';
    const out = await runMerge(xml, ['A.ch']);

    assert.ok(
      !out.includes('Evil.ch') && !out.includes('Titkos műsor'),
      `k=${k}: az idegen programme nem szivároghat át a chunk-határon`,
    );
    assert.equal(
      (out.match(/<programme\b/g) || []).length,
      1,
      `k=${k}: csak az engedélyezett programme van a kimenetben`,
    );
    assert.ok(out.includes('Jó műsor'), `k=${k}: az engedélyezett programme megvan`);
    assert.ok(out.trimEnd().endsWith('</tv>'), `k=${k}: </tv> zárás`);
  }
});

test('mergeEpgs: chunk-határon félbevágott <channel nyitótag is átvészeli a darabolást', async () => {
  // Az engedélyezett csatorna nyitótagje vágódik félbe a 64 KB-os határon,
  // majd utána programme-ok következnek.
  for (let k = 1; k <= 8; k++) {
    const padLen = 65536 - k - HEADER.length;
    const chan = channel('A.ch', 'A csatorna');
    const progs =
      prog('A.ch', '20260901090000', 'A műsor 1') +
      prog('Other.ch', '20260901090000', 'Más műsor') +
      prog('A.ch', '20260901100000', 'A műsor 2');
    const xml = HEADER + 'y'.repeat(padLen) + chan + progs + '</tv>\n';
    const out = await runMerge(xml, ['A.ch']);

    assert.ok(
      out.includes('<channel id="A.ch"'),
      `k=${k}: a félbevágott channel blokk helyesen kiíródott`,
    );
    assert.ok(
      !out.includes('Other.ch') && !out.includes('Más műsor'),
      `k=${k}: idegen programme nem szivárog`,
    );
    assert.equal((out.match(/<programme\b/g) || []).length, 2, `k=${k}: 2 engedélyezett programme`);
  }
});

test('mergeEpgs: duplikált channel blokk csak egyszer íródik ki, a programme-ok megmaradnak', async () => {
  const xml =
    HEADER +
    channel('A.ch', 'A csatorna') +
    channel('A.ch', 'A csatorna (dupla)') +
    prog('A.ch', '20260901090000', 'A műsor 1') +
    prog('A.ch', '20260901100000', 'A műsor 2') +
    '</tv>\n';

  const out = await runMerge(xml, ['A.ch']);
  assert.equal((out.match(/<channel\b/g) || []).length, 1, 'a duplikált channel egyszer szerepel');
  assert.equal((out.match(/<programme\b/g) || []).length, 2, 'mindkét programme megvan');
});

test('mergeEpgs: a kimenet kompakt - kihagyott elemek fehér space-e nem halmozódik', async () => {
  // Korábban minden kihagyott programme után ~3 bájt (\n + behúzás) maradt
  // a kimenetben; 34e kihagyott elemnél ez ~100 KB szemét volt.
  let xml = HEADER + channel('A.ch', 'A') + channel('B.ch', 'B');
  for (let i = 0; i < 500; i++) {
    xml += prog('B.ch', `2026090100${String(i % 60).padStart(2, '0')}00`, `B ${i}`);
  }
  xml += prog('A.ch', '20260901120000', 'A egyetlen műsor') + '</tv>\n';

  const out = await runMerge(xml, ['A.ch']);
  const longWhitespace = out.match(/\n[ \t]{2,}\n/g) || [];
  assert.equal(longWhitespace.length, 0, 'nincsenek behúzásból származó üressorok');
  assert.equal((out.match(/<programme\b/g) || []).length, 1);
});

test('mergeEpgs: az inventár a nem engedélyezett csatornákat is tartalmazza (tippelés adatforrása)', async () => {
  const xml =
    HEADER +
    channel('A.ch', 'HU - A csatorna') +
    channel('B.ch', 'HU - B csatorna') +
    channel('C.ch', 'HU - C csatorna') +
    prog('A.ch', '20260901090000', 'A műsor 1') +
    prog('B.ch', '20260901090000', 'B műsor 1') +
    '</tv>\n';

  const { result } = await runMergeFull(xml, ['A.ch']);

  // A kimenetre csak A.ch kerül, de az inventár mindhárom csatornát tartalmazza.
  const ids = result.inventory.map((e) => e.id).sort();
  assert.deepEqual(ids, ['A.ch', 'B.ch', 'C.ch']);
  for (const e of result.inventory) {
    assert.equal(e.country, 'XX', 'az inventár ország mezője a forrás országkódja');
    assert.match(e.displayName ?? '', /^HU - /, 'a display-name a forrásból származik');
  }
});

test('mergeEpgs: inventár deduplikáció - duplikált channel blokk egy bejegyzés', async () => {
  const xml =
    HEADER +
    channel('A.ch', 'HU - A') +
    channel('B.ch', 'HU - B') +
    channel('A.ch', 'HU - A (második)') +
    channel('B.ch', 'HU - B (második)') +
    '</tv>\n';

  const { result } = await runMergeFull(xml, ['A.ch', 'B.ch']);
  assert.equal(result.inventory.length, 2, 'csak 2 inventár-bejegyzés');
  const a = result.inventory.find((e) => e.id === 'A.ch');
  assert.equal(a?.displayName, 'HU - A', 'az első előfordulás nyer');
});

test('mergeEpgs: üres allowedIds esetén is felépül az inventár, a kimenet üres tv', async () => {
  // Hideg start: még egyetlen EPG ID sincs beállítva. Az epg.xml érvényesen
  // üres, DE az inventárnak tartalmaznia kell az összes forráscsatornát,
  // különbose a Tippelés gomb soha nem tudna első javaslatot adni.
  const xml =
    HEADER +
    channel('A.ch', 'HU - A') +
    channel('B.ch', 'HU - B') +
    prog('A.ch', '20260901090000', 'A műsor') +
    prog('B.ch', '20260901090000', 'B műsor') +
    '</tv>\n';

  const { out, result } = await runMergeFull(xml, []);
  assert.ok(out.trimEnd().endsWith('</tv>'), 'érvényes (üres) tv kimenet');
  assert.equal((out.match(/<programme\b/g) || []).length, 0);
  assert.equal((out.match(/<channel\b/g) || []).length, 0);
  assert.equal(result.inventory.length, 2, 'az inventár tartalmazza mindkét csatornát');
});
