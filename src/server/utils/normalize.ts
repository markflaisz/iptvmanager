

export function normalizeName(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') 
    .replace(/\([^)]*\)/g, ' ') 
    .replace(/\[[^\]]*\]/g, ' ') 
    .replace(/[^a-z0-9 .&+#-]/g, ' ')
    .replace(/[.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeChannelName(input: string): string {
  return normalizeName(input)
    .replace(/\b(hd|uhd|fhd|sd|4k|1080p|720p)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[^a-z0-9]/g, '');
}


export function stripCountryPrefix(input: string): string {
  return input.replace(/^[A-Z]{2,3}\s*-\s*/i, '');
}


export function similarity(a: string, b: string): number {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const compactA = na.replace(/[^a-z0-9]/g, '');
  const compactB = nb.replace(/[^a-z0-9]/g, '');
  if (compactA === compactB) return 1;
  if (compactA.includes(compactB) || compactB.includes(compactA)) return 0.85;
  if (na.includes(nb) || nb.includes(na)) return 0.85;
  const ta = tokenize(na);
  const tb = tokenize(nb);
  if (ta.length === 0 || tb.length === 0) return 0;
  const common = ta.filter((t) => tb.includes(t)).length;
  const union = new Set([...ta, ...tb]).size;
  const jaccard = common / union;
  if (jaccard >= 0.6) return 0.7;
  if (jaccard >= 0.35 && (na.startsWith(nb.slice(0, 6)) || nb.startsWith(na.slice(0, 6)))) return 0.5;
  
  return 0;
}

function tokenize(s: string): string[] {
  const words = s.split(/[^a-z0-9]+/).filter(Boolean);
  return words.map((w) => (w.length > 6 ? w.slice(0, 6) : w));
}
