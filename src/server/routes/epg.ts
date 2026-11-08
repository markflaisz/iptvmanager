import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/database';
import { listEpgIds, countEpgIds, searchEpgIds } from '../db/epgRepo';
import { suggestEpgIds } from '../services/epgService';
import type { EpgIdSuggestion } from '../../shared/types';

export interface EpgRouteDeps {
  db: Db;
}

export function registerEpgRoutes(app: FastifyInstance, deps: EpgRouteDeps): void {
  const { db } = deps;

  
  app.get('/api/epg/ids', async (request) => {
    const { q } = request.query as { q?: string };
    const total = countEpgIds(db);
    if (q && q.trim()) {
      const matches = searchEpgIds(db, q.trim(), 50).map((e) => e.id);
      return { ids: matches, total, filtered: matches.length };
    }
    return { ids: listEpgIds(db), total };
  });

  
  app.get('/api/epg/suggestions', async (request): Promise<EpgIdSuggestion[]> => {
    const { q, country, limit } = request.query as {
      q?: string;
      country?: string;
      limit?: string;
    };
    if (!q) return [];
    const n = Number.parseInt(limit ?? '6', 10);
    return suggestEpgIds(db, q, Number.isFinite(n) ? n : 6, country ?? undefined);
  });
}