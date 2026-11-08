import type { AppConfig } from '../config';
import type { Db } from '../db/database';
import { getSettings } from '../db/settingsRepo';
import { generateM3U, generateEPG } from './generator';
import { logger } from '../utils/log';



export interface SchedulerDeps {
  config: AppConfig;
  db: Db;
}

export function startSchedulers({ config, db }: SchedulerDeps): void {
  stopSchedulers();
  const settings = getSettings(db);

  const scheduleOne = (kind: 'm3u' | 'epg', intervalHours: number) => {
    if (!Number.isFinite(intervalHours) || intervalHours <= 0) {
      logger.info(`Ütemezett ${kind.toUpperCase()} kikapcsolva`);
      return;
    }
    const ms = intervalHours * 3_600_000;
    const timer = setInterval(async () => {
      logger.info(`Ütemezett ${kind.toUpperCase()} generálás indul`);
      try {
        if (kind === 'm3u') await generateM3U(db, config);
        else await generateEPG(db, config);
      } catch (err) {
        logger.error(`Ütemezett ${kind.toUpperCase()} generálás hibája`, {
          err: err instanceof Error ? err.message : err,
        });
      }
    }, ms);
    timer.unref();
    timers.push(timer);
    logger.info(`Ütemezett ${kind.toUpperCase()} generálás: ${intervalHours} óránként`);
  };

  scheduleOne('m3u', settings.m3uIntervalHours);
  scheduleOne('epg', settings.epgIntervalHours);
}

const timers: NodeJS.Timeout[] = [];

export function stopSchedulers(): void {
  for (const t of timers) clearInterval(t);
  timers.length = 0;
}