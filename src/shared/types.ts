

export const DEFAULT_SOURCE_URLS = {
  playlistIndexUrl: 'https://raw.githubusercontent.com/iptv-org/iptv/master/PLAYLISTS.md',
  playlistCountryUrlTemplate: 'https://iptv-org.github.io/iptv/countries/{code}.m3u',
  playlistApiUrl: 'https://api.github.com/repos/iptv-org/iptv/contents/streams',
  epgGuideUrl: 'https://www.open-epg.com/app/epgfetch.php',
} as const;

export interface Settings {
  
  serverIpOverride: string | null;
  
  m3uIntervalHours: number;
  
  epgIntervalHours: number;
  epgPastDays: number;
  epgFutureDays: number;
  
  playlistIndexUrl: string;
  playlistCountryUrlTemplate: string;
  playlistApiUrl: string;
  epgGuideUrl: string;
}

export interface GenStatus {
  
  serverIp: string;
  
  port: number;
  
  m3uUrl: string;
  epgUrl: string;
  
  lastM3USuccess: string | null;
  lastEPGSuccess: string | null;
  
  lastError: string | null;
  lastErrorAt: string | null;
  
  m3uIntervalHours: number;
  epgIntervalHours: number;
}

export interface Country {
  code: string;
  name: string;
  flag: string;
}


export interface ChannelInfo {
  
  key: string;
  tvgId: string | null;
  name: string;
  logo: string | null;
  url: string;
  groupTitle: string | null;
  userAgent: string | null;
  referrer: string | null;
  
  vlcOpts: string[];
  
  valid: boolean;
  country: string;
}


export interface SelectedChannel {
  id: number;
  country: string;
  sourceKey: string;
  tvgId: string | null;
  name: string;
  logo: string | null;
  url: string;
  groupTitle: string | null;
  userAgent: string | null;
  referrer: string | null;
  vlcOpts: string[];
  
  customName: string | null;
  
  epgId: string | null;
  epgIgnored: boolean;
  
  logoOverride: string | null;
  
  active: number;
  lastValidated: string | null;
  lastValid: number | null;
  addedAt: string;
  sortOrder: number;
  epgStatus?: EpgChannelStatus;
}

export interface EpgChannelStatus {
  channelId: number;
  name: string;
  epgId: string | null;
  state: 'ok' | 'ignored' | 'missing' | 'unconfigured' | 'unknown' | 'no_programmes';
  candidates: string[];
}

export interface EpgGenerationResult {
  ok: boolean;
  countries: string[];
  skippedCountries: { code: string; reason: string }[];
  issues: EpgChannelStatus[];
  warnings: string[];
}

export interface EpgAutoAssignResult {
  updated: { channelId: number; name: string; previousId: string | null; epgId: string }[];
  unresolved: EpgChannelStatus[];
  unchanged: number;
}


export interface CountryLoadResult {
  
  channels: ChannelInfo[];
  
  added: ChannelInfo[];
  
  removed: ChannelInfo[];
    
  fetchedTotal: number;
  loadedAt?: string;
  
  epg?: EpgCacheResult;
}

export interface CountryLoadChange {
  loadedAt: string;
  added: ChannelInfo[];
  removed: ChannelInfo[];
}

export interface CountryChanges {
  lastLoadedAt: string | null;
  channelCount: number;
  changes: CountryLoadChange[];
}


export interface LoadJobStatus {
  id: string;
  state: 'running' | 'done' | 'error';
  total: number;
  processed: number;
  valid: number;
  message?: string;
}


export interface EpgIdSuggestion {
  id: string;
  displayName: string | null;
  icon: string | null;
  score: number;
}

export interface GenerateSummary {
  m3u?: {
    ok: boolean;
    channelCount: number;
    skipped: { name: string; url: string; reason: string }[];
  };
  epg?: EpgGenerationResult;
  generatedAt: string;
}


export interface EpgCacheResult {
  ok: boolean;
  fresh: boolean;
  filePath: string | null;
  reason: string | null;
}

export interface SelectedRefreshResult {
  ok: number;
  failed: number;
  total: number;
  deactivated: number;
}
