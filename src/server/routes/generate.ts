import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/database';
import type { AppConfig } from '../config';
import { generateM3U, generateEPG, generateAll, isAnyGenerationRunning } from '../services/generator';
import type { GenerateSummary } from '../../shared/types';

export interface GenerateRouteDeps {
  config: AppConfig;
  db: Db;
}

export function registerGenerateRoutes(app: FastifyInstance, deps: GenerateRouteDeps): void {
  const { config, db } = deps;

  app.get('/api/generate/status', async () => {
    return { running: isAnyGenerationRunning() };
  });

  app.post('/api/generate', async (request, reply) => {
    if (isAnyGenerationRunning()) {
      return reply.code(409).send({ message: 'Generálás már folyamatban van.' });
    }
    const body = (request.body ?? {}) as { kinds?: unknown };
    const kinds = body.kinds === undefined ? ['all'] : body.kinds;
    const supported = new Set(['m3u', 'epg', 'all']);
    if (
      !Array.isArray(kinds) ||
      kinds.length === 0 ||
      kinds.some((kind) => typeof kind !== 'string' || !supported.has(kind))
    ) {
      return reply.code(400).send({ message: 'Érvénytelen generálási típus.' });
    }
    if (kinds.includes('all')) return generateAll(db, config);

    const result: GenerateSummary = { generatedAt: new Date().toISOString() };
    if (kinds.includes('m3u')) {
      const m3u = await generateM3U(db, config);
      result.m3u = { ok: m3u.ok, channelCount: m3u.channelCount, skipped: m3u.skipped };
    }
    if (kinds.includes('epg')) {
      const epg = await generateEPG(db, config);
      result.epg = { ok: epg.ok, countries: epg.countries, skippedCountries: epg.skippedCountries };
    }
    return result;
  });

  app.post('/api/generate/all', async (_request, reply) => {
    if (isAnyGenerationRunning()) {
      return reply.code(409).send({ message: 'Generálás már folyamatban van.' });
    }
    return generateAll(db, config);
  });
}
