import puppeteer from 'puppeteer';
import type { AppConfig } from '../config';
import { listOnlineStreamSources } from './onlineStreamSource';
import { logger } from '../utils/log';
import { sleep } from '../utils/concurrency';
import { validateStream } from './streamValidator';

function getStreamInfoUrl(playerUrl: string): string | null {
  try {
    const url = new URL(playerUrl);
    if (url.hostname !== 'onlinestream.live' || !url.pathname.includes('/videoplayer/')) return null;
    url.pathname = url.pathname.replace('/videoplayer/', '/online/');
    return url.toString();
  } catch {
    return null;
  }
}

function extractHlsUrls(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s<>"']+/gi) ?? [];
  return [...new Set(found
    .map((candidate) => candidate.replace(/[),;]+$/, ''))
    .filter((candidate) => {
      try {
        const url = new URL(candidate);
        return /\.m3u8?$/i.test(url.pathname);
      } catch {
        return false;
      }
    }))];
}

export async function scrapeOnlineStreams(config: AppConfig, keys: Set<string>): Promise<Map<string, string>> {
  const sources = listOnlineStreamSources(config).filter((source) => keys.has(source.channel.key));
  const result = new Map<string, string>();
  if (sources.length === 0) return result;
  const players = sources.filter((source) => source.type === 'player');
  for (const source of sources.filter((item) => item.type === 'direct')) {
    const valid = await validateStream({ url: source.sourceUrl, timeoutMs: config.streamValidateTimeoutMs });
    if (valid) result.set(source.channel.key, source.sourceUrl);
    else logger.warn(`A közvetlen onlinestream.live URL érvénytelen: ${source.channel.name}`);
  }
  if (players.length === 0) return result;

  const browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--allow-running-insecure-content',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  try {
    for (const source of players) {
      const { channel } = source;
      const page = await browser.newPage();
      try {
        const candidates = new Map<string, number>();
        const pendingResponses = new Set<Promise<void>>();
        page.on('response', async (response) => {
          const inspect = async () => {
            let isPlaylistUrl = false;
            try {
              const url = new URL(response.url());
              isPlaylistUrl = /\.m3u8(?:[?#]|$)/i.test(url.pathname + url.search);
            } catch {
              return;
            }
            if (!isPlaylistUrl || response.status() < 200 || response.status() >= 300) return;
            try {
              const body = await response.text();
              if (!/^\s*#EXTM3U\b/m.test(body)) return;
              const score = /#EXT-X-STREAM-INF\b/.test(body) ? 2 : /#EXTINF\b/.test(body) ? 1 : 0;
              if (score > 0) candidates.set(response.url(), score);
            } catch { }
          };
          const pending = inspect().finally(() => pendingResponses.delete(pending));
          pendingResponses.add(pending);
        });

        const infoUrl = getStreamInfoUrl(source.sourceUrl);
        if (infoUrl) {
          await page.goto(infoUrl, { waitUntil: 'domcontentloaded', timeout: config.streamValidateTimeoutMs });
          const info = await page.evaluate(() => (globalThis as any).document?.body?.innerText ?? '');
          for (const streamUrl of extractHlsUrls(info)) {
            if (await validateStream({ url: streamUrl, timeoutMs: config.streamValidateTimeoutMs })) {
              result.set(channel.key, streamUrl);
              break;
            }
          }
          if (result.has(channel.key)) continue;
        }

        await page.goto(source.sourceUrl, { waitUntil: 'domcontentloaded', timeout: config.streamValidateTimeoutMs });
        await sleep(3000);
        await Promise.allSettled([...pendingResponses]);
        const best = [...candidates.entries()].sort((a, b) => b[1] - a[1])[0];
        if (best) result.set(channel.key, best[0]);
        else logger.warn(`Nem sikerült érvényes HLS-listát kinyerni: ${channel.name}`);
      } catch (error) {
        logger.warn(`onlinestream.live scrape sikertelen: ${channel.name}`, {
          error: error instanceof Error ? error.message : String(error),
        });
      } finally {
        await page.close().catch(() => {});
      }
    }
  } finally {
    await browser.close();
  }
  return result;
}
