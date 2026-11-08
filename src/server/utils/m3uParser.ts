

export interface M3UEntry {
  tvgId: string | null;
  logo: string | null;
  groupTitle: string | null;
  name: string;
  url: string;
  userAgent: string | null;
  referrer: string | null;
  
  vlcOpts: string[];
}

interface ExtinfAttributes {
  tvgId: string | null;
  logo: string | null;
  groupTitle: string | null;
  userAgent: string | null;
  referrer: string | null;
  name: string;
}


function parseExtinf(line: string): ExtinfAttributes {
  const body = line.startsWith('#EXTINF') ? line.substring('#EXTINF'.length).trim() : line.trim();
  
  let attrEnd = -1;
  let inQuote = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '"') inQuote = !inQuote;
    if (ch === ',' && !inQuote) attrEnd = i;
  }
  let attrPart = body;
  let name = '';
  if (attrEnd >= 0) {
    attrPart = body.substring(0, attrEnd).trim();
    name = body.substring(attrEnd + 1).trim();
  }

  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z0-9-]+)\s*=\s*(?:"([^"]*)"|([^\s]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrPart)) !== null) {
    attrs[m[1]] = m[2] !== undefined ? m[2] : (m[3] ?? '');
  }

  return {
    tvgId: attrs['tvg-id'] || null,
    logo: attrs['tvg-logo'] || null,
    groupTitle: attrs['group-title'] || null,
    userAgent: attrs['http-user-agent'] || null,
    referrer: attrs['http-referrer'] || null,
    name,
  };
}

function parseVlcOpt(line: string, entry: Omit<M3UEntry, 'url'>): void {
  const body = line.substring('#EXTVLCOPT:'.length).trim();
  const eq = body.indexOf('=');
  if (eq < 0) return;
  const key = body.substring(0, eq).trim();
  const value = body.substring(eq + 1).trim();
  if (key === 'http-user-agent') entry.userAgent = value;
  else if (key === 'http-referrer') entry.referrer = value;
  else entry.vlcOpts.push(body);
}

export function parseM3U(content: string): M3UEntry[] {
  const entries: M3UEntry[] = [];
  let current: Omit<M3UEntry, 'url'> | null = null;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    if (line.startsWith('#EXTINF')) {
      const parsed = parseExtinf(line);
      current = {
        tvgId: parsed.tvgId,
        logo: parsed.logo,
        groupTitle: parsed.groupTitle,
        name: parsed.name,
        userAgent: parsed.userAgent,
        referrer: parsed.referrer,
        vlcOpts: [],
      };
    } else if (line.startsWith('#EXTVLCOPT')) {
      if (current) parseVlcOpt(line, current);
    } else if (line.startsWith('#')) {
      continue; 
    } else if (current) {
      entries.push({ ...current, url: line });
      current = null;
    }
  }
  return entries;
}