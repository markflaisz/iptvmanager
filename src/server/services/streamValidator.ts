import { USER_AGENT } from '../config';



export interface StreamToValidate {
  url: string;
  userAgent?: string | null;
  referrer?: string | null;
  timeoutMs?: number;
}

const MAX_PROBE_BYTES = 8_192;
const HLS_CT_RE = /mpegurl|vnd\.apple\.mpegurl|m3u8/i;
const HTML_CT_RE = /text\/html/i;
const MEDIA_CT_RE = /video|audio|octet-stream|binary|application\/dash\+xml|mp2t|mpegurl|m3u8/i;

function buildHeaders(opts: StreamToValidate): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': opts.userAgent || USER_AGENT,
    Accept: '*/*',
    'Accept-Encoding': 'identity',
  };
  if (opts.referrer) headers['Referer'] = opts.referrer;
  return headers;
}

async function readSome(res: Response, maxBytes: number): Promise<Uint8Array | null> {
  if (!res.body) return null;
  const reader = res.body.getReader();
  try {
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.length;
      }
    }
    if (chunks.length === 0) return new Uint8Array(0);
    const buf = Buffer.concat(chunks as Buffer[], total);
    return new Uint8Array(buf);
  } catch {
    return null;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function looksLikeHls(res: Response, url: string): boolean {
  const ct = (res.headers.get('content-type') ?? '').toLowerCase();
  return HLS_CT_RE.test(ct) || /\.m3u8?(?:[?#]|$)/i.test(url);
}


function isPlayableHlsPlaylist(probe: Uint8Array): boolean {
  const text = Buffer.from(probe).toString('utf8');
  if (!text.includes('#EXTM3U')) return false;

  let hasMediaTag = false;
  let hasUri = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      if (line.startsWith('#EXTINF') || line.startsWith('#EXT-X-STREAM-INF')) {
        hasMediaTag = true;
      }
      continue;
    }
    
    
    hasUri = true;
  }
  return hasMediaTag && hasUri;
}

async function tryHead(opts: StreamToValidate, timeoutMs: number): Promise<boolean | 'inconclusive'> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(opts.url, {
      method: 'HEAD',
      signal: controller.signal,
      redirect: 'follow',
      headers: buildHeaders(opts),
    });
    if (!(res.status >= 200 && res.status < 300)) return false;
    
    if (res.status === 204 || res.status === 206) return 'inconclusive';
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    const clRaw = res.headers.get('content-length');
    if (clRaw !== null) {
      const cl = Number(clRaw);
      
      if (Number.isFinite(cl) && cl > 0 && !HTML_CT_RE.test(ct) && !HLS_CT_RE.test(ct)) {
        if (MEDIA_CT_RE.test(ct)) return true;
      }
    }
    
    return 'inconclusive';
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function tryGet(
  opts: StreamToValidate,
  timeoutMs: number,
  rangeHeader?: string,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(opts.url, {
      method: 'GET',
      signal: controller.signal,
      redirect: 'follow',
      headers: rangeHeader
        ? { ...buildHeaders(opts), Range: rangeHeader }
        : buildHeaders(opts),
    });
    if (!(res.status >= 200 && res.status < 300)) return false;
    if (res.status === 204) return true;
    const body = await readSome(res, MAX_PROBE_BYTES);
    if (body === null) return false; 
    if (body.length === 0) return false; 

    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    if (looksLikeHls(res, opts.url)) {
      return isPlayableHlsPlaylist(body);
    }
    
    return !HTML_CT_RE.test(ct);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function validateStream(opts: StreamToValidate): Promise<boolean> {
  const timeoutMs = opts.timeoutMs ?? 8_000;
  
  
  
  if ((await tryHead(opts, timeoutMs)) === true) return true;

  const alive = await tryGet(opts, timeoutMs, `bytes=0-${MAX_PROBE_BYTES - 1}`);
  if (alive) return true;

  
  return tryGet(opts, timeoutMs);
}
