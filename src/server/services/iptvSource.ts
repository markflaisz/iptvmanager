import fs from 'node:fs';
import { DEFAULT_SOURCE_URLS, type ChannelInfo, type Country } from '../../shared/types';
import type { AppConfig } from '../config';
import type { Db } from '../db/database';
import { getSettings } from '../db/settingsRepo';
import { fetchText } from '../utils/http';
import { cachePath } from '../config';
import { parseM3U } from '../utils/m3uParser';
import { logger } from '../utils/log';
import { writeFileAtomically } from '../utils/files';



function sourceUrls(db: Db) {
  const settings = getSettings(db);
  return {
    index: settings.playlistIndexUrl,
    countryTemplate: settings.playlistCountryUrlTemplate,
    api: settings.playlistApiUrl,
  };
}

function flagFromCode(code: string): string {
  if (!/^[a-z]{2}$/i.test(code)) return '🏳️';
  return String.fromCodePoint(
    ...code
      .toUpperCase()
      .split('')
      .map((c) => 0x1f1e6 + c.charCodeAt(0) - 0x41),
  );
}

function parsePlaylistsMd(md: string): Country[] {
  const countries: Country[] = [];
  
  const re = /([\u{1F1E6}-\u{1F1FF}][\u{1F1E6}-\u{1F1FF}])\s+([^<\n]+?)\s*<code>https:\/\/iptv-org\.github\.io\/iptv\/countries\/([a-z0-9_-]+)\.m3u<\/code>/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md)) !== null) {
    countries.push({ code: m[3], name: m[2].trim(), flag: m[1] });
  }
  
  const seen = new Set<string>();
  const unique = countries.filter((c) => {
    if (seen.has(c.code)) return false;
    seen.add(c.code);
    return true;
  });
  unique.sort((a, b) => a.name.localeCompare(b.name));
  return unique;
}

async function fetchCountriesFromGitHubApi(apiUrl: string): Promise<Country[]> {
  
  const list = await fetchText(apiUrl, {
    timeoutMs: 20_000,
    headers: { Accept: 'application/vnd.github+json' },
    maxBytes: 2_000_000,
  });
  const files = JSON.parse(list) as { name: string }[];
  const codes = files
    .map((f) => f.name)
    .filter((n) => /^[a-z]{2}\.m3u$/.test(n))
    .map((n) => n.replace('.m3u', ''));
  const seen = new Set<string>();
  return codes
    .filter((c) => !seen.has(c) && seen.add(c))
    .sort()
    .map((code) => ({ code, name: code.toUpperCase(), flag: flagFromCode(code) }));
}

export function loadCountriesFromCache(config: AppConfig, sourceUrls?: readonly string[]): Country[] | null {
  const file = cachePath(config.dataDir, 'countries.json');
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
        fetchedAt: number;
        countries: Country[];
        sourceUrl?: string;
      };
      const matchesSource = !sourceUrls || sourceUrls.includes(parsed.sourceUrl ?? '');
      if (matchesSource && Date.now() - parsed.fetchedAt < config.playlistCacheMaxAgeMs) {
        return parsed.countries;
      }
    }
  } catch {
    
  }
  return null;
}

export function saveCountriesCache(config: AppConfig, countries: Country[], sourceUrl?: string): void {
  const file = cachePath(config.dataDir, 'countries.json');
  writeFileAtomically(file, JSON.stringify({ fetchedAt: Date.now(), countries, sourceUrl }));
}

export async function fetchCountries(config: AppConfig, db: Db): Promise<Country[]> {
  const urls = sourceUrls(db);
  const cached = loadCountriesFromCache(config, [urls.index, urls.api]);
  if (cached) return cached;
  try {
    const md = await fetchText(urls.index, { timeoutMs: 20_000, maxBytes: 2_000_000 });
    const countries = parsePlaylistsMd(md);
    if (countries.length > 0) {
      saveCountriesCache(config, countries, urls.index);
      return countries;
    }
    throw new Error('A PLAYLISTS.md nem tartalmazott ország-bejegyzést');
  } catch (err) {
    logger.warn('PLAYLISTS.md lehívás sikertelen, GitHub API fallback', {
      err: err instanceof Error ? err.message : err,
    });
    const apiCountries = await fetchCountriesFromGitHubApi(urls.api);
    saveCountriesCache(config, apiCountries, urls.api);
    return apiCountries;
  }
}

function loadCachedPlaylist(config: AppConfig, code: string, sourceUrl?: string): ChannelInfo[] | null {
  const file = cachePath(config.dataDir, 'playlists', `${code}.json`);
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
        fetchedAt: number;
        channels: ChannelInfo[];
        sourceUrl?: string;
      };
      if ((!sourceUrl || parsed.sourceUrl === sourceUrl) && Date.now() - parsed.fetchedAt < config.playlistCacheMaxAgeMs) {
        return parsed.channels;
      }
    }
  } catch {
    
  }
  return null;
}

function saveCachedPlaylist(config: AppConfig, code: string, channels: ChannelInfo[], sourceUrl?: string): void {
  const file = cachePath(config.dataDir, 'playlists', `${code}.json`);
  writeFileAtomically(file, JSON.stringify({ fetchedAt: Date.now(), channels, sourceUrl }));
}

export function mapPlaylistEntries(code: string, entries: ReturnType<typeof parseM3U>): ChannelInfo[] {
  return entries.map((entry, index) => ({
    key: entry.tvgId || entry.url || `${code}-${index}`,
    tvgId: entry.tvgId,
    name: entry.name || `${code.toUpperCase()} csatorna ${index + 1}`,
    logo: entry.logo,
    url: entry.url,
    groupTitle: entry.groupTitle,
    userAgent: entry.userAgent,
    referrer: entry.referrer,
    vlcOpts: entry.vlcOpts,
    valid: false,
    country: code,
  }));
}


export async function fetchCountryPlaylist(
  config: AppConfig,
  code: string,
  force = false,
  db?: Db,
): Promise<ChannelInfo[]> {
  const countryTemplate = db ? sourceUrls(db).countryTemplate : DEFAULT_SOURCE_URLS.playlistCountryUrlTemplate;
  const sourceUrl = countryTemplate.replace('{code}', code);
  if (!force) {
    const cached = loadCachedPlaylist(config, code, sourceUrl);
    if (cached) return cached;
  }
  const m3uText = await fetchText(sourceUrl, {
    timeoutMs: 30_000,
    maxBytes: 30_000_000,
  });
  const channels = mapPlaylistEntries(code, parseM3U(m3uText));
  saveCachedPlaylist(config, code, channels, sourceUrl);
  return channels;
}
