import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { collectEpgInventory, guideMap, parseOpenEpgGuides } from '../src/server/services/epgService';

test('Open-EPG guide-ok: az országkódok feloldása és az országonkénti több fájl megmarad', () => {
  const guides = parseOpenEpgGuides([
    { cou: 'Hungary 1', url: 'https://www.open-epg.com/files/hungary1.xml' },
    { cou: 'United States 1', url: 'https://www.open-epg.com/files/unitedstates1.xml' },
    { cou: 'United States 2', url: 'https://www.open-epg.com/files/unitedstates2.xml' },
  ]);

  const byCountry = guideMap(guides, ['hu', 'us']);
  assert.deepEqual(byCountry.get('HU')?.map((guide) => guide.cacheKey), ['hungary1']);
  assert.deepEqual(byCountry.get('US')?.map((guide) => guide.cacheKey), [
    'unitedstates1',
    'unitedstates2',
  ]);
});

test('country betöltésekor a guide-ból az EPG-tippelési index is felépíthető', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-epg-index-test-'));
  const filePath = path.join(dir, 'hungary1.xml');
  fs.writeFileSync(
    filePath,
    '<?xml version="1.0"?><tv><channel id="M1.hu"><display-name>M1</display-name></channel></tv>',
  );

  try {
    const inventory = await collectEpgInventory([{ countryCode: 'HU', filePath }]);
    assert.deepEqual(inventory, [
      { id: 'M1.hu', country: 'HU', displayName: 'M1', icon: null },
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
