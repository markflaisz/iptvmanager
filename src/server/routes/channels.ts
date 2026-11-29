import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/database';
import type { AppConfig } from '../config';
import { fetchCountries } from '../services/iptvSource';
import {
  startCountryLoad,
  getJobStatus,
  getJobResult,
  listKnownChannels,
} from '../services/countryLoad';
import { getSnapshotLoadedAt, getSnapshotChanges, getCountryChanges } from '../db/snapshotRepo';
import type { ChannelInfo, CountryLoadResult, CountryChanges } from '../../shared/types';
import { getOnlineStreamSnapshot, listOnlineStreamSources, saveOnlineStreamChannels } from '../services/onlineStreamSource';
import { scrapeOnlineStreams } from '../services/onlineStreamScraper';
import { getSetting, setSetting } from '../db/settingsRepo';

export interface ChannelsRouteDeps {
  config: AppConfig;
  db: Db;
}

export function registerChannelsRoutes(app: FastifyInstance, deps: ChannelsRouteDeps): void {
  const { config, db } = deps;

  app.get('/api/countries', async () => {
    return fetchCountries(config, db);
  });

  app.get('/api/selected-countries', async (): Promise<{ countries: string[]; initialized: boolean }> => {
    const stored = getSetting(db, 'selected_countries');
    try {
      const saved = JSON.parse(stored ?? '[]') as unknown;
      const countries = Array.isArray(saved)
        ? [...new Set(saved.filter((code): code is string => typeof code === 'string' && /^[a-z0-9_-]{2,10}$/i.test(code)).map((code) => code.toLowerCase()))]
        : [];
      return { countries, initialized: stored !== null };
    } catch {
      return { countries: [], initialized: stored !== null };
    }
  });

  app.put('/api/selected-countries', async (request, reply): Promise<string[] | { message: string }> => {
    const body = request.body as { countries?: unknown } | null;
    if (!body || !Array.isArray(body.countries) || body.countries.some((code) => typeof code !== 'string' || !/^[a-z0-9_-]{2,10}$/i.test(code))) {
      return reply.code(400).send({ message: 'Érvénytelen országlista.' });
    }
    const countries = [...new Set((body.countries as string[]).map((code) => code.toLowerCase()))];
    setSetting(db, 'selected_countries', JSON.stringify(countries));
    return countries;
  });

  app.get('/api/online-stream/channels', async () => getOnlineStreamSnapshot(config));
  app.post('/api/online-stream/load', async (_request, reply) => {
    const sources = listOnlineStreamSources(config);
    try {
      const urls = await scrapeOnlineStreams(config, new Set(sources.map((source) => source.channel.key)));
      const refreshed = sources.flatMap(({ channel }) => {
        const url = urls.get(channel.key);
        return url ? [{ ...channel, url, valid: true }] : [];
      });
      saveOnlineStreamChannels(config, refreshed);
      return { channels: refreshed, loadedAt: new Date().toISOString() };
    } catch (error) {
      return reply.code(502).send({ message: error instanceof Error ? error.message : String(error) });
    }
  });

  
  app.post('/api/countries/:code/load', async (request, reply) => {
    const { code } = request.params as { code: string };
    const { force } = (request.body ?? {}) as { force?: boolean };
    if (!/^[a-z0-9_-]{2,10}$/i.test(code)) {
      return reply.code(400).send({ message: 'Érvénytelen országkód' });
    }
    const job = startCountryLoad(config, db, code.toLowerCase(), Boolean(force));
    return job;
  });

  app.get('/api/countries/:code/load/status', async (request) => {
    const { code } = request.params as { code: string };
    return getJobStatus(code.toLowerCase()) ?? {
      id: '',
      state: 'done',
      total: 0,
      processed: 0,
      valid: 0,
    };
  });

  app.get('/api/countries/:code/load/result', async (request, reply) => {
    const { code } = request.params as { code: string };
    const result = getJobResult(code.toLowerCase());
    const loadedAt = getSnapshotLoadedAt(db, code.toLowerCase());
    // A scheduled refresh can be newer than the last manually loaded in-memory job.
    if (!result || (loadedAt && (!result.loadedAt || loadedAt > result.loadedAt))) {
      
      const known = listKnownChannels(db, code.toLowerCase());
      if (loadedAt) {
        const fallback: CountryLoadResult = {
          channels: known,
          added: [],
          removed: [],
          fetchedTotal: known.length,
          loadedAt,
          epg: undefined,
        };
        return fallback;
      }
      return reply.code(404).send({ message: 'Várj, amíg a betöltés elkészül.' });
    }
    return result;
  });

  
  app.get('/api/countries/:code/known-channels', async (request): Promise<ChannelInfo[]> => {
    const { code } = request.params as { code: string };
    return listKnownChannels(db, code.toLowerCase());
  });

  app.get('/api/countries/:code/load/changes', async (request) => {
    const { code } = request.params as { code: string };
    return getSnapshotChanges(db, code.toLowerCase());
  });

  app.get('/api/countries/:code/changes', async (request): Promise<CountryChanges> => {
    const { code } = request.params as { code: string };
    return getCountryChanges(db, code.toLowerCase());
  });
}
