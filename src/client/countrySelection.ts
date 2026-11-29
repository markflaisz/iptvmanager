const LEGACY_SELECTED_COUNTRIES_KEY = 'iptv-manager:selected-countries';

export function readLegacySelectedCountries(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(LEGACY_SELECTED_COUNTRIES_KEY) ?? '[]') as unknown;
    return Array.isArray(saved)
      ? [...new Set(saved.filter((code): code is string => typeof code === 'string' && /^[a-z0-9_-]{2,10}$/i.test(code)).map((code) => code.toLowerCase()))]
      : [];
  } catch {
    return [];
  }
}

export function clearLegacySelectedCountries(): void {
  try { localStorage.removeItem(LEGACY_SELECTED_COUNTRIES_KEY); } catch { }
}
