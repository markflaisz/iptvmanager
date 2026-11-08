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
import { getSnapshotLoadedAt, getSnapshotChanges } from '../db/snapshotRepo';
import type { ChannelInfo, CountryLoadResult } from '../../shared/types';
import { getOnlineStreamSnapshot, listOnlineStreamSources, saveOnlineStreamChannels } from '../services/onlineStreamSource';
import { scrapeOnlineStreams } from '../services/onlineStreamScraper';

export interface ChannelsRouteDeps {
  config: AppConfig;
  db: Db;
}

export function registerChannelsRoutes(app: FastifyInstance, deps: ChannelsRouteDeps): void {
  const { config, db } = deps;

  app.get('/api/countries', async () => {
    return fetchCountries(config, db);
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
    if (!result) {
      
      const known = listKnownChannels(db, code.toLowerCase());
            if (known.length > 0) {
        const fallback: CountryLoadResult = {
          channels: known,
          added: [],
          removed: [],
          fetchedTotal: known.length,
          loadedAt: getSnapshotLoadedAt(db, code.toLowerCase()) ?? undefined,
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
}
