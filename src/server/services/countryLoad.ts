import type { AppConfig } from '../config';
import type { Db } from '../db/database';
import type { ChannelInfo, CountryLoadResult, EpgCacheResult, LoadJobStatus } from '../../shared/types';
import { logger } from '../utils/log';
import { fetchCountryPlaylist } from './iptvSource';
import { validateStream } from './streamValidator';
import { mapLimit } from '../utils/concurrency';
import { getSnapshot, saveSnapshot, getSnapshotLoadedAt } from '../db/snapshotRepo';
import { replaceDeadSelectedUrl } from '../db/channelsRepo';
import { cacheCountryEpg } from './epgService';



interface JobEntry extends LoadJobStatus {
  result?: CountryLoadResult;
  error?: string;
}

const jobs = new Map<string, JobEntry>();

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}


export function getJobStatus(code: string): LoadJobStatus | null {
  const job = jobs.get(code);
  if (!job) return null;
  return { id: job.id, state: job.state, total: job.total, processed: job.processed, valid: job.valid };
}

export function getJobResult(code: string): CountryLoadResult | null {
  return jobs.get(code)?.result ?? null;
}

export function startCountryLoad(config: AppConfig, db: Db, code: string, force: boolean): LoadJobStatus {
  const existing = jobs.get(code);
  if (existing && existing.state === 'running') {
    return {
      id: existing.id,
      state: 'running',
      total: existing.total,
      processed: existing.processed,
      valid: existing.valid,
    };
  }

  const job: JobEntry = {
    id: makeId(),
    state: 'running',
    total: 0,
    processed: 0,
    valid: 0,
  };
  jobs.set(code, job);

    
  void (async () => {
    try {
      const playlist = await fetchCountryPlaylist(config, code, force, db);
      job.total = playlist.length;

      
      
      const epgPromise = cacheCountryEpg(config, db, code);

      const results = await mapLimit(playlist, config.streamValidateConcurrency, async (ch) => {
        const valid = await validateStream({
          url: ch.url,
          userAgent: ch.userAgent,
          referrer: ch.referrer,
          timeoutMs: config.streamValidateTimeoutMs,
        });
        job.processed += 1;
        if (valid) {
          job.valid += 1;
          return { ...ch, valid: true };
        }
        return { ...ch, valid: false };
      });

      const validChannels = results.filter((c) => c.valid);
      for (const channel of validChannels) {
        replaceDeadSelectedUrl(db, channel.key, channel.url);
      }
      
      const diff = saveSnapshot(db, code, playlist);

      
      let epgResult: EpgCacheResult;
      try {
        epgResult = await epgPromise;
      } catch (err) {
        epgResult = {
          ok: false,
          fresh: false,
          filePath: null,
          reason: err instanceof Error ? err.message : String(err),
        };
      }

      job.result = {
        channels: validChannels,
        added: diff.added,
        removed: diff.removed,
        fetchedTotal: playlist.length,
        loadedAt: getSnapshotLoadedAt(db, code) ?? undefined,
        epg: epgResult,
      };
      job.state = 'done';
      if (epgResult.ok) {
        logger.info(`Ország betöltve + EPG gyorsítótárazva: ${code} (${validChannels.length}/${playlist.length} élő)`);
      } else {
        logger.info(`Ország betöltve (EPG sikertelen): ${code} (${validChannels.length}/${playlist.length} élő)`, {
          reason: epgResult.reason,
        });
      }
    } catch (err) {
      job.state = 'error';
      job.error = err instanceof Error ? err.message : String(err);
      logger.error(`Ország betöltés hiba: ${code}`, { err: job.error });
    }
  })();

  return { id: job.id, state: 'running', total: 0, processed: 0, valid: 0 };
}


export function listKnownChannels(db: Db, code: string): ChannelInfo[] {
  return getSnapshot(db, code) ?? [];
}
