import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/database';
import type { AppConfig } from '../config';
import { listSelected, addSelected, updateSelected, removeSelected, reorderSelected } from '../db/channelsRepo';
import { epgIdExists } from '../db/epgRepo';
import { refreshSelectedStreams } from '../services/maintenance';
import type { ChannelInfo, SelectedChannel, SelectedRefreshResult } from '../../shared/types';

export interface SelectedRouteDeps {
  config: AppConfig;
  db: Db;
}

export function registerSelectedRoutes(app: FastifyInstance, deps: SelectedRouteDeps): void {
  const { config, db } = deps;

  app.get('/api/selected', async (): Promise<SelectedChannel[]> => {
    return listSelected(db, false);
  });

  app.post('/api/selected', async (request, reply) => {
    const body = request.body as ChannelInfo;
    if (!body || !body.url || !body.name) {
      return reply.code(400).send({ message: 'Hiányzó adatok (url, name)' });
    }
    try {
      const url = new URL(body.url);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Unsupported protocol');
    } catch {
      return reply.code(400).send({ message: 'Adj meg érvényes HTTP vagy HTTPS stream URL-t.' });
    }
    const row = addSelected(db, body);
    return row;
  });

  app.put('/api/selected/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId < 1) {
      return reply.code(400).send({ message: 'Érvénytelen csatornaazonosító.' });
    }
    const patch = (request.body ?? {}) as {
      url?: string;
      customName?: string | null;
      epgId?: string | null;
      logoOverride?: string | null;
    };

    if (patch.url !== undefined) {
      patch.url = patch.url.trim();
      if (!patch.url) {
        return reply.code(400).send({ message: 'A stream linkje nem lehet üres.' });
      }
      try {
        const url = new URL(patch.url);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Unsupported protocol');
      } catch {
        return reply.code(400).send({ message: 'Adj meg érvényes HTTP vagy HTTPS stream URL-t.' });
      }
    }

    
    if (patch.epgId !== undefined && patch.epgId !== null && patch.epgId.trim() !== '') {
      const candidate = patch.epgId.trim();
      if (!epgIdExists(db, candidate)) {
        return reply.code(400).send({
          message: `A(z) "${candidate}" EPG ID nem létezik az aktuális EPG-ben. Előbb generálj EPG-t, vagy adj meg másik ID-t.`,
        });
      }
      patch.epgId = candidate;
    }

    try {
      updateSelected(db, numericId, {
        url: patch.url,
        customName: patch.customName !== undefined ? patch.customName : undefined,
        epgId: patch.epgId !== undefined ? (patch.epgId?.trim() || null) : undefined,
        logoOverride:
          patch.logoOverride !== undefined ? (patch.logoOverride?.trim() || null) : undefined,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ismeretlen hiba';
      if (message.includes('UNIQUE constraint failed')) {
        return reply.code(409).send({ message: 'Ez a stream link már szerepel a kiválasztott csatornák között.' });
      }
      return reply.code(404).send({ message });
    }
    return listSelected(db, false).find((c) => c.id === numericId);
  });

  app.delete('/api/selected/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId < 1) {
      return reply.code(400).send({ message: 'Érvénytelen csatornaazonosító.' });
    }
    removeSelected(db, numericId);
    return { ok: true };
  });

  app.put('/api/selected/order', async (request, reply) => {
    const body = (request.body ?? {}) as { ids?: unknown };
    if (!Array.isArray(body.ids) || body.ids.some((id) => !Number.isInteger(id) || (id as number) < 1)) {
      return reply.code(400).send({ message: 'Érvénytelen csatornasorrend.' });
    }
    const activeIds = listSelected(db, true).map((channel) => channel.id);
    const activeIdSet = new Set(activeIds);
    const requestedIds = body.ids as number[];
    if (
      new Set(requestedIds).size !== requestedIds.length ||
      requestedIds.length !== activeIds.length ||
      requestedIds.some((id) => !activeIdSet.has(id))
    ) {
      return reply.code(400).send({ message: 'A sorrendnek minden aktív csatornát pontosan egyszer kell tartalmaznia.' });
    }
    reorderSelected(db, requestedIds);
    return listSelected(db, true);
  });

  
  app.post('/api/selected/refresh', async (): Promise<SelectedRefreshResult> => {
    return refreshSelectedStreams(db, config);
  });
}
