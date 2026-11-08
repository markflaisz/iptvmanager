import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { validateStream } from '../src/server/services/streamValidator';

/**
 * Regressziós tesztek a stream-validációhoz.
 *
 * Korábbi hiba: a validáció kizárólag a HTTP-státuszt nézte, ezért a halott
 * csatornák (üres test, HTML hibaoldal, szegmens nélküli #EXTM3U) is
 * „élőnek" számítottak, és bekerültek a generált M3U-ba.
 */

const PLAYLIST_LIVE =
  '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.000000,\n' +
  'https://media.example/live/seg1.ts\n#EXTINF:6.000000,\nhttps://media.example/live/seg2.ts\n';

const PLAYLIST_LIVE_RELATIVE =
  '#EXTM3U\n#EXT-X-VERSION:6\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.000000,\n' +
  '1788285654.ts\n#EXTINF:4.000000,\n1788285660.ts\n';

const PLAYLIST_MASTER =
  '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1280000,RESOLUTION=1280x720\nindex_720.m3u8\n' +
  '#EXT-X-STREAM-INF:BANDWIDTH=2560000,RESOLUTION=1920x1080\nindex_1080.m3u8\n';

const PLAYLIST_EMPTY = '#EXTM3U\n';

type Handler = (req: http.IncomingMessage, res: http.ServerResponse) => void;

async function withServer(handler: Handler, fn: (url: string) => Promise<void>): Promise<void> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

function hls(body: string): Handler {
  return (_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/x-mpegURL' });
    res.end(body);
  };
}

test('validálás: üres testre 200 → HALOTT', async () => {
  await withServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/x-mpegURL' });
    res.end();
  }, async (url) => {
    assert.equal(await validateStream({ url, timeoutMs: 3_000 }), false);
  });
});

test('validálás: HTML hibaoldal 200 → HALOTT', async () => {
  await withServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<html><body>Sajnos ez a csatorna nem elérhető.</body></html>');
  }, async (url) => {
    assert.equal(await validateStream({ url, timeoutMs: 3_000 }), false);
  });
});

test('validálás: szegmens nélküli #EXTM3U → HALOTT', async () => {
  await withServer(hls(PLAYLIST_EMPTY), async (url) => {
    assert.equal(await validateStream({ url, timeoutMs: 3_000 }), false);
  });
});

test('validálás: élő HLS abszolút szegmensekkel → ÉLŐ', async () => {
  await withServer(hls(PLAYLIST_LIVE), async (url) => {
    assert.equal(await validateStream({ url, timeoutMs: 3_000 }), true);
  });
});

test('validálás: élő HLS relatív szegmens-URI-val → ÉLŐ', async () => {
  await withServer(hls(PLAYLIST_LIVE_RELATIVE), async (url) => {
    assert.equal(await validateStream({ url, timeoutMs: 3_000 }), true);
  });
});

test('validálás: master playlist (#EXT-X-STREAM-INF) → ÉLŐ', async () => {
  await withServer(hls(PLAYLIST_MASTER), async (url) => {
    assert.equal(await validateStream({ url, timeoutMs: 3_000 }), true);
  });
});

test('validálás: m3u8 kiterjesztés is HLS-nek számít', async () => {
  await withServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' }); // rossz headert küld a szerver
    res.end(PLAYLIST_LIVE_RELATIVE);
  }, async (url) => {
    const withExt = `${url}/channel.m3u8`;
    assert.equal(await validateStream({ url: withExt, timeoutMs: 3_000 }), true);
  });
});

test('validálás: direkt média (video/mp2t) → ÉLŐ', async () => {
  await withServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'video/mp2t' });
    res.end(Buffer.from('0000b0fc00006e0000000000000000000000', 'hex'));
  }, async (url) => {
    assert.equal(await validateStream({ url, timeoutMs: 3_000 }), true);
  });
});

test('validálás: 404 → HALOTT', async () => {
  await withServer((_req, res) => {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('nincs ilyen');
  }, async (url) => {
    assert.equal(await validateStream({ url, timeoutMs: 3_000 }), false);
  });
});

test('validálás: HEAD 200, de GET 403 → HALOTT', async () => {
  await withServer((req, res) => {
    if (req.method === 'HEAD') res.writeHead(200).end();
    else res.writeHead(403).end();
  }, async (url) => {
    assert.equal(await validateStream({ url, timeoutMs: 3_000 }), false);
  });
});

test('validálás: HEAD elutasítás (405) után GET-del élő HLS → ÉLŐ', async () => {
  await withServer((req, res) => {
    if (req.method === 'HEAD') res.writeHead(405).end();
    else {
      res.writeHead(200, { 'Content-Type': 'application/x-mpegURL' });
      res.end(PLAYLIST_LIVE);
    }
  }, async (url) => {
    assert.equal(await validateStream({ url, timeoutMs: 3_000 }), true);
  });
});