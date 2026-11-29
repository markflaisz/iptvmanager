import type {
  Settings,
  GenStatus,
  Country,
  ChannelInfo,
  CountryLoadResult,
  CountryLoadChange,
  CountryChanges,
  LoadJobStatus,
  SelectedChannel,
  EpgIdSuggestion,
  GenerateSummary,
  SelectedRefreshResult,
  EpgAutoAssignResult,
} from '../shared/types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  
  
  const hasBody = typeof init?.body === 'string' && init.body.length > 0;
  const res = await fetch(url, {
    headers: {
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { message?: string };
      if (body.message) message = body.message;
    } catch {
      
    }
    throw new Error(message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  getStatus: () => request<GenStatus>('/api/status'),

  getSettings: () => request<Settings>('/api/settings'),
  saveSettings: (s: Settings) =>
    request<Settings>('/api/settings', { method: 'PUT', body: JSON.stringify(s) }),
  restartServer: () =>
    request<{ ok: boolean; message: string }>('/api/restart', { method: 'POST' }),

  countries: () => request<Country[]>('/api/countries'),
  selectedCountries: () => request<{ countries: string[]; initialized: boolean }>('/api/selected-countries'),
  saveSelectedCountries: (countries: string[]) =>
    request<string[]>('/api/selected-countries', { method: 'PUT', body: JSON.stringify({ countries }) }),
  onlineStreamChannels: () => request<{ channels: ChannelInfo[]; loadedAt: string | null }>('/api/online-stream/channels'),
  loadOnlineStream: () => request<{ channels: ChannelInfo[]; loadedAt: string }>('/api/online-stream/load', { method: 'POST' }),

  startLoad: (code: string, force = false) =>
    request<LoadJobStatus>(`/api/countries/${code}/load`, {
      method: 'POST',
      body: JSON.stringify({ force }),
    }),
  loadStatus: (code: string) => request<LoadJobStatus>(`/api/countries/${code}/load/status`),
  loadResult: (code: string) => request<CountryLoadResult>(`/api/countries/${code}/load/result`),
  loadChanges: (code: string) => request<CountryLoadChange[]>(`/api/countries/${code}/load/changes`),
  countryChanges: (code: string) => request<CountryChanges>(`/api/countries/${code}/changes`),
  knownChannels: (code: string) => request<ChannelInfo[]>(`/api/countries/${code}/known-channels`),

  selected: () => request<SelectedChannel[]>('/api/selected'),
  addSelected: (ch: ChannelInfo) =>
    request<SelectedChannel>('/api/selected', { method: 'POST', body: JSON.stringify(ch) }),
  updateSelected: (
    id: number,
    patch: { url?: string; customName?: string | null; epgId?: string | null; epgIgnored?: boolean; logoOverride?: string | null },
  ) => request<SelectedChannel>(`/api/selected/${id}`, { method: 'PUT', body: JSON.stringify(patch) }),
  removeSelected: (id: number) =>
    request<{ ok: boolean }>(`/api/selected/${id}`, { method: 'DELETE' }),
  reorderSelected: (ids: number[]) =>
    request<SelectedChannel[]>('/api/selected/order', {
      method: 'PUT',
      body: JSON.stringify({ ids }),
    }),
  refreshSelected: () =>
    request<SelectedRefreshResult>('/api/selected/refresh', { method: 'POST' }),
  autoAssignEpgIds: () =>
    request<EpgAutoAssignResult>('/api/selected/auto-epg', { method: 'POST' }),

  epgSuggestions: (q: string, country?: string, limit = 6) => {
    const params = new URLSearchParams({ q, limit: String(limit) });
    if (country) params.set('country', country);
    return request<EpgIdSuggestion[]>(`/api/epg/suggestions?${params}`);
  },
  epgIdCount: async (): Promise<number> => {
    const resp = await request<{ ids: string[]; total: number }>('/api/epg/ids?q=zzz&limit=1').catch(
      () => null,
    );
    if (resp) return resp.total;
    const full = await request<{ ids: string[]; total: number }>('/api/epg/ids');
    return full.total;
  },

  generate: (kinds?: string[]) =>
    request<GenerateSummary>('/api/generate', { method: 'POST', body: JSON.stringify({ kinds }) }),
};

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('hu-HU', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
