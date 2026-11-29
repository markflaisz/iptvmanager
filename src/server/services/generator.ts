import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../config';
import { ensureDir } from '../config';
import type { Db } from '../db/database';
import { listSelected } from '../db/channelsRepo';
import { getSettings, setLastSuccess, setGenerationError } from '../db/settingsRepo';
import { validateStream } from './streamValidator';
import { mapLimit } from '../utils/concurrency';
import { logger } from '../utils/log';
import { fetchGuides, guideMap, downloadEpgForCountry, mergeEpgs, inventoryWithProgrammeCounts } from './epgService';
import { replaceEpgInventoryForCountries } from '../db/epgRepo';
import { checkChannelEpg } from './epgResolution';
import { recoverInactiveStreams } from './maintenance';
import { scrapeOnlineStreams } from './onlineStreamScraper';
import { listOnlineStreamChannels, listOnlineStreamSources, saveOnlineStreamChannels } from './onlineStreamSource';
import type { GenerateSummary, EpgGenerationResult } from '../../shared/types';
import { writeFileAtomically } from '../utils/files';



const M3U_PATH = 'iptv.m3u';
const EPG_PATH = 'epg.xml';


type GenerationKind = 'm3u' | 'epg' | 'all';
const running = new Set<GenerationKind>();

function reserveGeneration(kind: GenerationKind): void {
  const conflicts = kind === 'all'
    ? running.size > 0
    : running.has(kind) || running.has('all');
  if (conflicts) {
    throw new Error('Generálás már fut');
  }
  running.add(kind);
}

export function isAnyGenerationRunning(): boolean {
  return running.size > 0;
}

function escapeM3u(value: string | null | undefined): string {
  return (value ?? '').replace(/[\r\n]/g, ' ');
}

function escapeM3uAttribute(value: string | null | undefined): string {
  return escapeM3u(value).replace(/"/g, '&quot;');
}

export interface M3uResult {
  ok: boolean;
  channelCount: number;
  skipped: { name: string; url: string; reason: string }[];
}

async function generateM3UImpl(db: Db, config: AppConfig): Promise<M3uResult> {
  const skipped: M3uResult['skipped'] = [];
  try {
    await recoverInactiveStreams(db, config);
    let channels = listSelected(db, true);
    const onlineKeys = new Set(channels.filter((channel) => channel.sourceKey.startsWith('online-stream:')).map((channel) => channel.sourceKey));
    if (onlineKeys.size > 0) {
      const scraped = await scrapeOnlineStreams(config, onlineKeys);
      const previousByKey = new Map(listOnlineStreamChannels(config).map((channel) => [channel.key, channel]));
      const onlineChannels = listOnlineStreamSources(config).flatMap(({ channel }) => {
        if (onlineKeys.has(channel.key)) {
          const url = scraped.get(channel.key);
          return url ? [{ ...channel, url, valid: true }] : [];
        }
        const previous = previousByKey.get(channel.key);
        return previous?.valid ? [previous] : [];
      });
      saveOnlineStreamChannels(config, onlineChannels);
      for (const channel of channels) {
        const url = scraped.get(channel.sourceKey);
        if (url && url !== channel.url) {
          db.prepare('UPDATE selected_channels SET url = ?, last_validated = NULL, last_valid = NULL WHERE id = ?').run(url, channel.id);
        }
      }
      channels = listSelected(db, true);
    }
    logger.info(`M3U generálás indul (${channels.length} aktív csatorna)`);

    const validationResults = await mapLimit(channels, config.streamValidateConcurrency, async (ch) => {
      const valid = await validateStream({
        url: ch.url,
        userAgent: ch.userAgent,
        referrer: ch.referrer,
        timeoutMs: config.streamValidateTimeoutMs,
      });
      return { ch, valid };
    });

    let validCount = 0;
    const outPath = path.join(config.dataDir, M3U_PATH);
    ensureDir(path.dirname(outPath));

    const lines: string[] = ['#EXTM3U\n'];
    for (const { ch, valid } of validationResults) {
      const nowIso = new Date().toISOString();
      if (!valid) {
        skipped.push({ name: ch.name, url: ch.url, reason: 'A stream nem elérhető' });
        db.prepare('UPDATE selected_channels SET last_validated = ?, last_valid = 0 WHERE id = ?').run(
          nowIso,
          ch.id,
        );
        continue;
      }
      validCount += 1;
      db.prepare('UPDATE selected_channels SET last_validated = ?, last_valid = 1 WHERE id = ?').run(
        nowIso,
        ch.id,
      );

      const displayName = escapeM3u(ch.customName || ch.name);
      const logo = escapeM3uAttribute(ch.logoOverride || ch.logo);
      const tvgId = escapeM3uAttribute(ch.epgId || ch.tvgId);
      const groupTitle = escapeM3uAttribute(ch.groupTitle || (ch.country || '').toUpperCase());

      const attrs: string[] = [];
      if (tvgId) attrs.push(`tvg-id="${tvgId}"`);
      if (logo) attrs.push(`tvg-logo="${logo}"`);
      lines.push(
        `#EXTINF:-1${attrs.length ? ' ' + attrs.join(' ') + ' ' : ' '}group-title="${groupTitle}",${displayName}\n`,
      );
      if (ch.userAgent) lines.push(`#EXTVLCOPT:http-user-agent=${ch.userAgent}\n`);
      if (ch.referrer) lines.push(`#EXTVLCOPT:http-referrer=${ch.referrer}\n`);
      for (const opt of ch.vlcOpts) {
        if (opt) lines.push(`#EXTVLCOPT:${opt}\n`);
      }
      lines.push(`${ch.url}\n`);
    }

    writeFileAtomically(outPath, lines.join(''));
    logger.info(`M3U kész: ${validCount} csatorna, ${skipped.length} kihagyva`);
    setLastSuccess(db, 'm3u', new Date().toISOString());
    setGenerationError(db, 'm3u', null);
    return { ok: true, channelCount: validCount, skipped };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('M3U generálás hibája', { message });
    setGenerationError(db, 'm3u', `M3U: ${message}`);
    return { ok: false, channelCount: 0, skipped };
  }
}

export async function generateM3U(db: Db, config: AppConfig): Promise<M3uResult> {
  reserveGeneration('m3u');
  try {
    return await generateM3UImpl(db, config);
  } finally {
    running.delete('m3u');
  }
}

export type EpgResult = EpgGenerationResult;

async function generateEPGImpl(db: Db, config: AppConfig): Promise<EpgResult> {
  const failed = (message: string, skippedCountries: EpgResult['skippedCountries'] = []): EpgResult => {
    setGenerationError(db, 'epg', `EPG: ${message}`);
    return { ok: false, countries: [], skippedCountries, issues: [], warnings: [message] };
  };
  try {
    const channels = listSelected(db, true);
    const countryCodes = [...new Set(channels.map((c) => c.country.toLowerCase()))].sort();
    const allowedIds: Set<string> = new Set(
      channels.map((c) => c.epgId?.trim() ?? '').filter((id) => id !== ''),
    );
    logger.info(
      `EPG generálás indul (országok: ${countryCodes.join(', ') || 'nincs'}, EPG ID-k: ${allowedIds.size})`,
    );

    if (countryCodes.length === 0) {
      const message = 'Nincs kiválasztott csatorna, így nincs ország-EPG sem';
      return failed(message);
    }

    const guides = await fetchGuides(config, db, true);
    const guideByCode = guideMap(guides, countryCodes);
    const skippedCountries: EpgResult['skippedCountries'] = [];
    const warnings: string[] = [];

    const sources: { countryCode: string; filePath: string }[] = [];
    for (const code of countryCodes) {
      const countryGuides = guideByCode.get(code.toUpperCase()) ?? [];
      if (countryGuides.length === 0) {
        skippedCountries.push({ code, reason: 'Az Open-EPG-n nincs guide ehhez az országhoz' });
        continue;
      }
      try {
        const countrySources: typeof sources = [];
        for (const guide of countryGuides) {
          const dl = await downloadEpgForCountry(config, guide, true);
          countrySources.push({ countryCode: code.toUpperCase(), filePath: dl.filePath });
          if (!dl.fresh) warnings.push(`${code.toUpperCase()}: az EPG letöltése sikertelen, korábbi műsorújságot használunk`);
        }
        // Do not replace a country's index with only part of its guides.
        sources.push(...countrySources);
      } catch (err) {
        skippedCountries.push({
          code,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (sources.length === 0) {
      const message = 'Egyik országhoz sem sikerült EPG-t letölteni';
      return failed(message, skippedCountries);
    }

    const outPath = path.join(config.dataDir, EPG_PATH);
    const settings = getSettings(db);
    const now = Date.now();
    const window = {
      start: now - settings.epgPastDays * 86400000,
      end: now + settings.epgFutureDays * 86400000,
    };
    const tempPath = `${outPath}.tmp`;
    let data: Awaited<ReturnType<typeof mergeEpgs>>;
    try {
      data = await mergeEpgs(sources, tempPath, allowedIds, window);
      fs.renameSync(tempPath, outPath);
    } catch (error) {
      fs.rmSync(tempPath, { force: true });
      throw error;
    }
    const inventory = inventoryWithProgrammeCounts(data);
    const statuses = channels.map((channel) => checkChannelEpg(channel, inventory));
    const issues = statuses.filter((status) => status.state !== 'ok' && status.state !== 'ignored');
    if (issues.length) {
      warnings.push(`${issues.length} csatornánál hibás vagy hiányzó EPG ID, illetve hiányzó műsoradat található. Ellenőrizd a Szerkesztés oldalon.`);
    }
    for (const skipped of skippedCountries) warnings.push(`${skipped.code.toUpperCase()}: ${skipped.reason}`);
    const countries = [...new Set(sources.map((source) => source.countryCode))];
    replaceEpgInventoryForCountries(db, countries, inventory);
    const ok = warnings.length === 0;
    if (ok) setLastSuccess(db, 'epg', new Date().toISOString());
    logger.info(
      `EPG kész: ${inventory.length} inventár-bejegyzés, ${issues.length} problémás csatorna`,
    );
    setGenerationError(db, 'epg', ok ? null : `EPG figyelmeztetés: ${warnings.join(' · ')}`);
    return { ok, countries, skippedCountries, issues, warnings };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('EPG generálás hibája', { message });
    return failed(message);
  }
}

export async function generateEPG(db: Db, config: AppConfig): Promise<EpgResult> {
  reserveGeneration('epg');
  try {
    return await generateEPGImpl(db, config);
  } finally {
    running.delete('epg');
  }
}


export async function generateAll(db: Db, config: AppConfig): Promise<GenerateSummary> {
  reserveGeneration('all');
  const generatedAt = new Date().toISOString();
  try {
    const m3u = await generateM3UImpl(db, config);
    const epg = await generateEPGImpl(db, config);
    return {
      m3u: { ok: m3u.ok, channelCount: m3u.channelCount, skipped: m3u.skipped },
      epg,
      generatedAt,
    };
  } finally {
    running.delete('all');
  }
}
