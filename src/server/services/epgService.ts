import fs from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import type { AppConfig } from '../config';
import { cachePath, ensureDir } from '../config';
import { fetchJson, downloadGzipToFile } from '../utils/http';
import { logger } from '../utils/log';
import { normalizeName, similarity, stripCountryPrefix } from '../utils/normalize';
import type { Db } from '../db/database';
import { getSettings } from '../db/settingsRepo';
import {
  replaceEpgInventory,
  replaceEpgInventoryForCountries,
  type EpgInventoryEntry,
} from '../db/epgRepo';
import type { EpgIdSuggestion } from '../../shared/types';
import { DEFAULT_SOURCE_URLS } from '../../shared/types';
import { writeFileAtomically } from '../utils/files';



export interface EpgGuide {
  countryName: string;
  xmlUrl: string;
  gzUrl: string;
  
  cacheKey: string;
}

interface OpenEpgGuideResponse {
  cou: string;
  url: string;
}


const OPEN_EPG_COUNTRY_ALIASES: Record<string, string[]> = {
  ae: ['uae'],
  ba: ['bosnia'],
  ci: ['ivory coast'],
  cz: ['czech'],
  do: ['dominican'],
  gb: ['united kingdom'],
  hk: ['hong kong'],
  kr: ['korea'],
  mk: ['macedonia'],
  mo: ['macau'],
  ps: ['palestine'],
  ru: ['russia'],
  tr: ['turkey'],
  tt: ['trinidad'],
  tw: ['taiwan'],
  us: ['united states'],
};

function normalizeCountryName(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function countryNamesForCode(code: string): Set<string> {
  const lower = code.toLowerCase();
  const names = new Set(OPEN_EPG_COUNTRY_ALIASES[lower] ?? []);
  try {
    const displayName = new Intl.DisplayNames(['en'], { type: 'region' }).of(code.toUpperCase());
    if (displayName) names.add(normalizeCountryName(displayName));
  } catch {
    
  }
  return names;
}

export async function fetchGuides(config: AppConfig, db: Db, force = false): Promise<EpgGuide[]> {
  const cacheFile = cachePath(config.dataDir, 'open-epg-guides.json');
  const guideUrl = getSettings(db).epgGuideUrl || DEFAULT_SOURCE_URLS.epgGuideUrl;
  let staleGuides: EpgGuide[] | null = null;
  try {
    if (fs.existsSync(cacheFile)) {
      const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as {
        fetchedAt: number;
        guides: EpgGuide[];
        guideUrl?: string;
      };
      if (!force && parsed.guideUrl === guideUrl && Date.now() - parsed.fetchedAt < config.guideCacheMaxAgeMs) {
        return parsed.guides;
      }
      if (parsed.guideUrl === guideUrl && Array.isArray(parsed.guides)) staleGuides = parsed.guides;
    }
  } catch {
    
  }

  try {
    const response = await fetchJson<OpenEpgGuideResponse[]>(guideUrl, { timeoutMs: 30_000 });
    const guides = parseOpenEpgGuides(response);
    if (guides.length === 0) throw new Error('Az Open-EPG üres vagy érvénytelen guide-listát adott vissza');
    ensureDir(path.dirname(cacheFile));
    writeFileAtomically(cacheFile, JSON.stringify({ fetchedAt: Date.now(), guides, guideUrl }));
    return guides;
  } catch (error) {
    if (staleGuides?.length) {
      logger.warn('Open-EPG guide-lista frissítése sikertelen, lejárt cache használata', {
        error: error instanceof Error ? error.message : String(error),
      });
      return staleGuides;
    }
    throw error;
  }
}

export function parseOpenEpgGuides(response: OpenEpgGuideResponse[]): EpgGuide[] {
  const seen = new Set<string>();
  return response.flatMap((entry) => {
    if (!entry || typeof entry.cou !== 'string' || typeof entry.url !== 'string') return [];
    try {
      const parsed = new URL(entry.url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return [];
      const cacheKey = path.basename(parsed.pathname, '.xml').replace(/[^a-z0-9_-]/gi, '_');
      if (!cacheKey || seen.has(cacheKey)) return [];
      seen.add(cacheKey);
      const compressedUrl = new URL(parsed);
      compressedUrl.pathname = `${compressedUrl.pathname}.gz`;
      return [{
        countryName: entry.cou.trim(),
        xmlUrl: parsed.toString(),
        gzUrl: compressedUrl.toString(),
        cacheKey,
      }];
    } catch {
      return [];
    }
  });
}


export function guideMap(guides: EpgGuide[], countryCodes: Iterable<string>): Map<string, EpgGuide[]> {
  const wanted = [...countryCodes].map((code) => [code.toUpperCase(), countryNamesForCode(code)] as const);
  const result = new Map<string, EpgGuide[]>();
  for (const guide of guides) {
    const sourceCountry = normalizeCountryName(guide.countryName.replace(/\s+\d+$/, ''));
    for (const [code, names] of wanted) {
      if (!names.has(sourceCountry)) continue;
      const matching = result.get(code) ?? [];
      matching.push(guide);
      result.set(code, matching);
      break;
    }
  }
  return result;
}


export async function downloadEpgForCountry(
  config: AppConfig,
  guide: EpgGuide,
  force = true,
): Promise<{ filePath: string; fresh: boolean }> {
  const filePath = cachePath(config.dataDir, 'epg', `${guide.cacheKey}.xml`);

  const exists = fs.existsSync(filePath);
  if (exists && !force) {
    return { filePath, fresh: true };
  }

  ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    const bytes = await downloadGzipToFile(guide.gzUrl, tmpPath, 180_000);
    if (bytes < 1000) throw new Error(`A(z) ${guide.countryName} EPG túl kicsi (${bytes} bájt)`);
    const head = fs.readFileSync(tmpPath, 'utf8').slice(0, 2000);
    if (!head.includes('<tv') && !head.includes('<channels')) {
      throw new Error(`A(z) ${guide.countryName} EPG nem érvényes XMLTV (nincs <tv> gyökér)`);
    }
    fs.renameSync(tmpPath, filePath);
    return { filePath, fresh: true };
  } catch (err) {
    fs.rmSync(tmpPath, { force: true });
    if (exists) {
      logger.warn(`EPG frissítés sikertelen, régi cache-t használom: ${guide.countryName}`, {
        err: err instanceof Error ? err.message : err,
      });
      return { filePath, fresh: false };
    }
    throw err;
  }
}

export interface CountryEpgCacheResult {
  ok: boolean;
  
  fresh: boolean;
  filePath: string | null;
  reason: string | null;
}


export async function cacheCountryEpg(
  config: AppConfig,
  db: Db,
  code: string,
): Promise<CountryEpgCacheResult> {
  const upper = code.toUpperCase();
  try {
    const guides = await fetchGuides(config, db, true);
    const countryGuides = guideMap(guides, [upper]).get(upper) ?? [];
    if (countryGuides.length === 0) {
      return {
        ok: false,
        fresh: false,
        filePath: null,
        reason: `Az Open-EPG-n nincs guide ehhez az országhoz (${upper})`,
      };
    }
    const downloads = await Promise.all(countryGuides.map((guide) => downloadEpgForCountry(config, guide, true)));
    const settings = getSettings(db);
    const now = Date.now();
    const data = await collectEpgData(
      downloads.map((download) => ({ countryCode: upper, filePath: download.filePath })),
      { start: now - settings.epgPastDays * 86400000, end: now + settings.epgFutureDays * 86400000 },
    );
    replaceEpgInventoryForCountries(db, [upper], inventoryWithProgrammeCounts(data));
    return { ok: true, fresh: downloads.every((dl) => dl.fresh), filePath: downloads[0]?.filePath ?? null, reason: null };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    logger.warn(`EPG gyorsítótárazás sikertelen: ${upper}`, { reason });
    return { ok: false, fresh: false, filePath: null, reason };
  }
}

interface ChannelBlock {
  id: string;
  displayName: string | null;
  icon: string | null;
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  parseTagValue: false,
  trimValues: true,
});

function parseChannelBlock(block: string): ChannelBlock {
  const id = xmlAttribute(block, 'id') ?? '';
  let displayName: string | null = null;
  let icon: string | null = null;
  try {
    const parsed = xmlParser.parse(block);
    const channel = parsed.channel as Record<string, unknown> | undefined;
    if (channel) {
      const dn = channel['display-name'];
      displayName =
        typeof dn === 'string' ? dn : ((dn as { '#text': string } | undefined)?.['#text'] ?? null);
      const ic = channel['icon'];
      if (ic && typeof ic === 'object') {
        icon = (ic as Record<string, unknown>)['@_src'] as string;
      } else if (typeof ic === 'string' && ic.startsWith('http')) {
        icon = ic;
      }
    }
  } catch {
    
  }
  return { id, displayName, icon };
}

interface MergeContext {
  out: { write(chunk: string): unknown };
  seenIds: Set<string>;
  
  inventorySeen: Set<string>;
  inventory: EpgInventoryEntry[];
  countryCode: string;
  
  allowedIds: Set<string>;
  windowStart: number;
  windowEnd: number;
  programmeCounts: Map<string, number>;
}

function xmlAttribute(block: string, name: string): string | null {
  const openingTag = block.slice(0, block.indexOf('>') + 1);
  const match = new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`).exec(openingTag);
  if (!match) return null;
  return match[2].replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, value: string) => {
    const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    if (named[value]) return named[value];
    const code = value.startsWith('#x') ? Number.parseInt(value.slice(2), 16) : Number(value.slice(1));
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

function xmltvDate(value: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\s*([+-])(\d{2})(\d{2}))?/.exec(value.trim());
  if (!m) return null;
  const timestamp = Date.UTC(
    Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]),
  );
  const offsetHours = Number(m[8] ?? 0);
  const offsetMinutes = Number(m[9] ?? 0);
  if (offsetHours > 23 || offsetMinutes > 59) return null;
  const offset = (offsetHours * 60 + offsetMinutes) * 60_000 * (m[7] === '-' ? -1 : 1);
  const date = new Date(timestamp - offset);
  return Number.isNaN(date.getTime()) ? null : date.getTime();
}


function handleBlock(block: string, type: 'channel' | 'programme', ctx: MergeContext): void {
  if (type === 'channel') {
    const id = xmlAttribute(block, 'id') ?? '';
    if (!id) return;
    
    
    
    if (!ctx.inventorySeen.has(id)) {
      ctx.inventorySeen.add(id);
      const parsed = parseChannelBlock(block);
      ctx.inventory.push({
        id: parsed.id,
        country: ctx.countryCode,
        displayName: parsed.displayName,
        icon: parsed.icon,
      });
    }
    if (!ctx.allowedIds.has(id) || ctx.seenIds.has(id)) return;
    ctx.seenIds.add(id);
    ctx.out.write(`\n${block}`);
  } else {
    const channelId = xmlAttribute(block, 'channel');
    if (!channelId) return;
    const start = xmlAttribute(block, 'start');
    const stop = xmlAttribute(block, 'stop') ?? xmlAttribute(block, 'end');
    const parsedStart = start ? xmltvDate(start) : null;
    const parsedStop = stop ? xmltvDate(stop) : null;
    if (parsedStart !== null && parsedStart > ctx.windowEnd) return;
    if (parsedStop !== null && parsedStop < ctx.windowStart) return;
    ctx.programmeCounts.set(channelId, (ctx.programmeCounts.get(channelId) ?? 0) + 1);
    if (ctx.allowedIds.has(channelId)) ctx.out.write(`\n${block}`);
  }
}


async function copyCountryContent(filePath: string, ctx: MergeContext): Promise<void> {
  const readStream = fs.createReadStream(filePath, {
    encoding: 'utf8',
    highWaterMark: 64 * 1024,
  });

  const state = { buffer: '', insideRoot: false, done: false };

  for await (const rawChunk of readStream) {
    state.buffer += rawChunk as string;
    let guard = 0;
    while (!state.done && guard < 500_000) {
      guard += 1;
      if (!state.insideRoot) {
        const tvIdx = state.buffer.indexOf('<tv');
        if (tvIdx === -1) {
          
          state.buffer = state.buffer.length > 64 ? state.buffer.slice(-64) : state.buffer;
          break;
        }
        const closeIdx = state.buffer.indexOf('>', tvIdx);
        if (closeIdx === -1) {
          state.buffer = state.buffer.slice(tvIdx);
          break;
        }
        state.buffer = state.buffer.slice(closeIdx + 1);
        state.insideRoot = true;
        continue;
      }

      
      const chIdx = state.buffer.indexOf('<channel');
      const prIdx = state.buffer.indexOf('<programme');
      let elemIdx = -1;
      let elemType: 'channel' | 'programme' | null = null;
      if (chIdx !== -1 && (prIdx === -1 || chIdx < prIdx)) {
        elemIdx = chIdx;
        elemType = 'channel';
      } else if (prIdx !== -1) {
        elemIdx = prIdx;
        elemType = 'programme';
      }

      const tvEnd = state.buffer.indexOf('</tv>');
      if (tvEnd !== -1 && (elemIdx === -1 || tvEnd < elemIdx)) {
        
        
        
        ctx.out.write('\n');
        state.done = true;
        state.buffer = '';
        break;
      }

      if (elemIdx === -1) {
        
        
        
        
        
        const lastLt = state.buffer.lastIndexOf('<');
        if (lastLt !== -1 && !state.buffer.slice(lastLt).includes('>')) {
          state.buffer = state.buffer.slice(lastLt);
        } else {
          state.buffer = '';
        }
        break;
      }
      if (elemIdx > 0) {
        
        
        state.buffer = state.buffer.slice(elemIdx);
        continue;
      }
      
      const closeTag = elemType === 'channel' ? '</channel>' : '</programme>';
      const closeIdx = state.buffer.indexOf(closeTag);
      if (closeIdx === -1) break; 
      const block = state.buffer.slice(0, closeIdx + closeTag.length);
      state.buffer = state.buffer.slice(closeIdx + closeTag.length);
      handleBlock(block, elemType as 'channel' | 'programme', ctx);
    }
    if (state.done) break;
  }
}

export interface MergeResult {
  inventory: EpgInventoryEntry[];
  bytesWritten: number;
  programmeCounts: Map<string, number>;
}

export function inventoryWithProgrammeCounts(data: Pick<MergeResult, 'inventory' | 'programmeCounts'>): EpgInventoryEntry[] {
  return data.inventory.map((entry) => ({ ...entry, programmeCount: data.programmeCounts.get(entry.id) ?? 0 }));
}


export async function mergeEpgs(
  sources: { countryCode: string; filePath: string }[],
  outputPath: string,
  allowedIds: Set<string>,
  window?: { start: number; end: number },
): Promise<MergeResult> {
  ensureDir(path.dirname(outputPath));
  const out = fs.createWriteStream(outputPath, { flags: 'w' });
  const ctx: MergeContext = {
    out,
    seenIds: new Set(),
    inventorySeen: new Set(),
    inventory: [],
    countryCode: '',
    allowedIds,
    windowStart: window?.start ?? Number.NEGATIVE_INFINITY,
    windowEnd: window?.end ?? Number.POSITIVE_INFINITY,
    programmeCounts: new Map(),
  };

  out.write(
    '<?xml version="1.0" encoding="UTF-8"?>\n<tv generator-info-name="IPTV-org manager" generator-info-url="https://github.com/iptv-org" source-info-name="Open-EPG (merged)">\n',
  );

  for (const src of sources) {
    ctx.countryCode = src.countryCode.toUpperCase();
    await copyCountryContent(src.filePath, ctx);
  }

  out.write('</tv>\n');
  await new Promise<void>((resolve, reject) => {
    out.end((err: Error | null) => (err ? reject(err) : resolve()));
  });

  const bytesWritten = fs.statSync(outputPath).size;
  logger.info(`EPG egyesítés kész: ${bytesWritten} bájt`, {
    countries: sources.map((s) => s.countryCode),
  });
  return { inventory: ctx.inventory, bytesWritten, programmeCounts: ctx.programmeCounts };
}


export async function collectEpgInventory(
  sources: { countryCode: string; filePath: string }[],
): Promise<EpgInventoryEntry[]> {
  return (await collectEpgData(sources)).inventory;
}

export async function collectEpgData(
  sources: { countryCode: string; filePath: string }[],
  window?: { start: number; end: number },
): Promise<Pick<MergeResult, 'inventory' | 'programmeCounts'>> {
  const ctx: MergeContext = {
    out: { write: () => undefined },
    seenIds: new Set(),
    inventorySeen: new Set(),
    inventory: [],
    countryCode: '',
    allowedIds: new Set(),
    windowStart: window?.start ?? Number.NEGATIVE_INFINITY,
    windowEnd: window?.end ?? Number.POSITIVE_INFINITY,
    programmeCounts: new Map(),
  };
  for (const src of sources) {
    ctx.countryCode = src.countryCode.toUpperCase();
    await copyCountryContent(src.filePath, ctx);
  }
  return { inventory: ctx.inventory, programmeCounts: ctx.programmeCounts };
}


export function suggestEpgIds(db: Db, query: string, limit = 6, country?: string): EpgIdSuggestion[] {
  const normQuery = normalizeName(query);
  if (!normQuery) return [];
  const all = db
    .prepare(
      `SELECT id, country, display_name AS displayName, icon FROM epg_inventory${
        country ? ' WHERE country = ?' : ''
      }`,
    )
    .all(...(country ? [country.toUpperCase()] : [])) as EpgInventoryEntry[];

  const scored = all
    .map((entry) => {
      const displayBase = stripCountryPrefix(entry.displayName ?? '');
      const idBase = entry.id.replace(/@.*$/, '').replace(/^[A-Z]{2,3}\s*-\s*/, '');
      let score = Math.max(
        similarity(normQuery, displayBase),
        similarity(normQuery, idBase),
      );
      if (entry.displayName?.toLowerCase().includes(normQuery) && normQuery.length >= 3) {
        score = Math.max(score, 0.5);
      }
      return { ...entry, score };
    })
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((e) => ({
      id: e.id,
      displayName: e.displayName,
      icon: e.icon,
      score: e.score,
    }));
  return scored;
}


export function saveInventory(db: Db, entries: EpgInventoryEntry[]): void {
  replaceEpgInventory(db, entries);
}
