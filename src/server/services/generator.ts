import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../config';
import { ensureDir } from '../config';
import type { Db } from '../db/database';
import { listSelected } from '../db/channelsRepo';
import { getSettings, setLastSuccess, setLastError } from '../db/settingsRepo';
import { validateStream } from './streamValidator';
import { mapLimit } from '../utils/concurrency';
import { logger } from '../utils/log';
import { fetchGuides, guideMap, downloadEpgForCountry, mergeEpgs, saveInventory, type MergeResult } from './epgService';
import { recoverInactiveStreams } from './maintenance';
import { scrapeOnlineStreams } from './onlineStreamScraper';
import { listOnlineStreamChannels, listOnlineStreamSources, saveOnlineStreamChannels } from './onlineStreamSource';
import type { GenerateSummary } from '../../shared/types';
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
    setLastError(db, null);
    return { ok: true, channelCount: validCount, skipped };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('M3U generálás hibája', { message });
    setLastError(db, `M3U: ${message}`);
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

export interface EpgResult {
  ok: boolean;
  countries: string[];
  skippedCountries: { code: string; reason: string }[];
}

async function generateEPGImpl(db: Db, config: AppConfig): Promise<EpgResult> {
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
      setLastError(db, `EPG: ${message}`);
      return { ok: false, countries: [], skippedCountries: [] };
    }

    
    
    
    
    
    const noEpgIds = allowedIds.size === 0;

    const guides = await fetchGuides(config, db);
    const guideByCode = guideMap(guides, countryCodes);
    const skippedCountries: EpgResult['skippedCountries'] = [];

    const sources: { countryCode: string; filePath: string }[] = [];
    for (const code of countryCodes) {
      const countryGuides = guideByCode.get(code.toUpperCase()) ?? [];
      if (countryGuides.length === 0) {
        skippedCountries.push({ code, reason: 'Az Open-EPG-n nincs guide ehhez az országhoz' });
        continue;
      }
      try {
        for (const guide of countryGuides) {
          const dl = await downloadEpgForCountry(config, guide, true);
          sources.push({ countryCode: code.toUpperCase(), filePath: dl.filePath });
        }
      } catch (err) {
        skippedCountries.push({
          code,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (sources.length === 0) {
      const message = 'Egyik országhoz sem sikerült EPG-t letölteni';
      setLastError(db, `EPG: ${message}`);
      return { ok: false, countries: [], skippedCountries };
    }

    const outPath = path.join(config.dataDir, EPG_PATH);
    const settings = getSettings(db);
    const now = Date.now();
    const tempPath = `${outPath}.tmp`;
    let result: MergeResult;
    try {
      result = await mergeEpgs(sources, tempPath, allowedIds, {
        start: now - settings.epgPastDays * 86400000,
        end: now + settings.epgFutureDays * 86400000,
      });
      fs.renameSync(tempPath, outPath);
    } catch (error) {
      fs.rmSync(tempPath, { force: true });
      throw error;
    }
    saveInventory(db, result.inventory);
    setLastSuccess(db, 'epg', new Date().toISOString());
    logger.info(
      `EPG kész: ${result.inventory.length} inventár-bejegyzés, ${result.bytesWritten} bájt`,
    );
    if (noEpgIds) {
      const message =
        'Egyik aktív csatornának sincs EPG ID beállítva - az epg.xml üres, de a tippeléshez szükséges EPG inventár frissült.';
      setLastError(db, `EPG: ${message}`);
      return { ok: false, countries: sources.map((s) => s.countryCode), skippedCountries };
    }
    setLastError(
      db,
      skippedCountries.length
        ? `EPG figyelmeztetés: ${skippedCountries.length} ország kimaradt`
        : null,
    );
    return { ok: true, countries: sources.map((s) => s.countryCode), skippedCountries };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('EPG generálás hibája', { message });
    setLastError(db, `EPG: ${message}`);
    return { ok: false, countries: [], skippedCountries: [] };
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
    setLastError(
      db,
      !m3u.ok && !epg.ok
        ? 'Mindkét generálás hibával zárult'
        : !m3u.ok
          ? 'Az M3U generálás hibával zárult'
          : !epg.ok
            ? 'Az EPG generálás hibával zárult'
            : null,
    );
    return {
      m3u: { ok: m3u.ok, channelCount: m3u.channelCount, skipped: m3u.skipped },
      epg: { ok: epg.ok, countries: epg.countries, skippedCountries: epg.skippedCountries },
      generatedAt,
    };
  } finally {
    running.delete('all');
  }
}
