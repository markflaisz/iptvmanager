import type { FastifyInstance } from 'fastify';
import { isIP } from 'node:net';
import type { Db } from '../db/database';
import type { AppConfig } from '../config';
import { getSettings, saveSettings, getLastSuccess, getLastError } from '../db/settingsRepo';
import { resolveServerIp, buildUrls } from '../services/hostIp';
import type { GenStatus, Settings } from '../../shared/types';


export type RestartFn = () => Promise<{ serverIp: string }>;

export interface SettingsRouteDeps {
  config: AppConfig;
  db: Db;
  restart: RestartFn;
  restartSchedulers: () => void;
}

export function registerSettingsRoutes(app: FastifyInstance, deps: SettingsRouteDeps): void {
  const { config, db } = deps;

  app.get('/api/settings', async () => {
    return getSettings(db);
  });

  app.put('/api/settings', async (request, reply) => {
    const body = (request.body ?? {}) as Partial<Settings>;
    const current = getSettings(db);

    const boundedNumber = (v: unknown, fallback: number, max: number): number => {
      const n = typeof v === 'number'
        ? v
        : typeof v === 'string' && v.trim() !== ''
          ? Number(v)
          : Number.NaN;
      if (!Number.isFinite(n) || n < 0 || n > max) return fallback;
      return n;
    };
    const ip = typeof body.serverIpOverride === 'string' ? body.serverIpOverride.trim() : '';
    if (ip && !isIP(ip)) {
      return reply.code(400).send({ message: 'Érvénytelen IP-cím formátum' });
    }

    const next: Settings = {
      serverIpOverride: ip || null,
      m3uIntervalHours: boundedNumber(body.m3uIntervalHours, current.m3uIntervalHours, 168),
      epgIntervalHours: boundedNumber(body.epgIntervalHours, current.epgIntervalHours, 168),
      epgPastDays: boundedNumber(body.epgPastDays, current.epgPastDays, 30),
      epgFutureDays: boundedNumber(body.epgFutureDays, current.epgFutureDays, 30),
      playlistIndexUrl: body.playlistIndexUrl?.trim() || current.playlistIndexUrl,
      playlistCountryUrlTemplate:
        body.playlistCountryUrlTemplate?.trim() || current.playlistCountryUrlTemplate,
      playlistApiUrl: body.playlistApiUrl?.trim() || current.playlistApiUrl,
      epgGuideUrl: body.epgGuideUrl?.trim() || current.epgGuideUrl,
    };
    const sourceUrls = [
      next.playlistIndexUrl,
      next.playlistCountryUrlTemplate,
      next.playlistApiUrl,
      next.epgGuideUrl,
    ];
    const hasInvalidUrl = sourceUrls.some((value) => {
      try {
        const url = new URL(value);
        return url.protocol !== 'http:' && url.protocol !== 'https:';
      } catch {
        return true;
      }
    });
    if (hasInvalidUrl) {
      return reply.code(400).send({ message: 'A külső forrás URL-eknek http:// vagy https:// címmel kell kezdődniük.' });
    }
    if (!next.playlistCountryUrlTemplate.includes('{code}')) {
      return reply.code(400).send({ message: 'Az ország playlist URL-sablonjának tartalmaznia kell a {code} helyőrzőt.' });
    }
    saveSettings(db, next);
    deps.restartSchedulers();
    return next;
  });

  
  app.post('/api/restart', async () => {
    
    setImmediate(() => {
      deps
        .restart()
        .then((r) => app.log.info(`Szerver újraindítva, IP: ${r.serverIp}`))
        .catch((err) =>
          app.log.error(
            `Szerver újraindítás hiba: ${err instanceof Error ? err.message : err}`,
          ),
        );
    });
    return {
      ok: true,
      message: 'A szerver újraindul; kérlek frissítsd az oldalt néhány másodperc múlva.',
    };
  });

  app.get('/api/status', async (): Promise<GenStatus> => {
    const settings = getSettings(db);
    const serverIp = resolveServerIp(config, db);
    const urls = buildUrls(serverIp, config.port);
    const error = getLastError(db);
    return {
      serverIp,
      port: config.port,
      m3uUrl: urls.m3uUrl,
      epgUrl: urls.epgUrl,
      lastM3USuccess: getLastSuccess(db, 'm3u'),
      lastEPGSuccess: getLastSuccess(db, 'epg'),
      lastError: error.message,
      lastErrorAt: error.at,
      m3uIntervalHours: settings.m3uIntervalHours,
      epgIntervalHours: settings.epgIntervalHours,
    };
  });
}
