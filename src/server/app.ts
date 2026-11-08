import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import type { AppConfig } from './config';
import type { Db } from './db/database';
import type { RestartFn } from './routes/settings';
import { registerSettingsRoutes } from './routes/settings';
import { registerChannelsRoutes } from './routes/channels';
import { registerSelectedRoutes } from './routes/selected';
import { registerEpgRoutes } from './routes/epg';
import { registerGenerateRoutes } from './routes/generate';
import { logger } from './utils/log';


export interface RuntimeContext {
  config: AppConfig;
  db: Db;
  restart: RestartFn;
  restartSchedulers: () => void;
}

export function buildApp(runtime: RuntimeContext): FastifyInstance {
  const { config, db } = runtime;
  const app = Fastify({ logger: false, bodyLimit: 1_000_000 });

  
  const distPath = path.join(process.cwd(), 'dist');
  if (fs.existsSync(path.join(distPath, 'index.html'))) {
    void app.register(fastifyStatic, {
      root: distPath,
      prefix: '/',
      index: ['index.html'],
      decorateReply: true,
    });
  }

  
  registerSettingsRoutes(app, {
    config,
    db,
    restart: runtime.restart,
    restartSchedulers: runtime.restartSchedulers,
  });
  registerChannelsRoutes(app, { config, db });
  registerSelectedRoutes(app, { config, db });
  registerEpgRoutes(app, { db });
  registerGenerateRoutes(app, { config, db });

  
  app.get('/iptv.m3u', async (_request, reply) => {
    const file = path.join(config.dataDir, 'iptv.m3u');
    if (!fs.existsSync(file)) {
      return reply
        .code(404)
        .type('text/plain; charset=utf-8')
        .send('A lejátszólista még nem lett legenerálva. Válassz csatornákat, majd generálj.');
    }
    return reply
      .type('audio/x-mpegurl') 
      .header('Content-Disposition', 'inline; filename="iptv.m3u"')
      .header('Cache-Control', 'no-cache')
      .send(fs.createReadStream(file));
  });

  app.get('/epg.xml', async (_request, reply) => {
    const file = path.join(config.dataDir, 'epg.xml');
    if (!fs.existsSync(file)) {
      return reply
        .code(404)
        .type('text/plain; charset=utf-8')
        .send('Az EPG még nem lett legenerálva. Válassz csatornákat, majd generálj.');
    }
    return reply
      .type('application/xml')
      .header('Content-Disposition', 'inline; filename="epg.xml"')
      .header('Cache-Control', 'no-cache')
      .send(fs.createReadStream(file));
  });

  
  app.get('/healthz', async () => ({ ok: true }));

  
  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/')) {
      return reply.code(404).type('application/json').send({ message: 'Végpont nem található' });
    }
    const indexFile = path.join(distPath, 'index.html');
    if (fs.existsSync(indexFile)) {
      return reply.type('text/html').send(fs.createReadStream(indexFile));
    }
    return reply
      .code(404)
      .type('text/plain')
      .send('A frontend nem lett lefordítva. Futtasd: npm run build:client');
  });

  
  app.setErrorHandler((err, request, reply) => {
    logger.error(`Hiba a(z) ${request.method} ${request.url} útvonalon`, {
      message: err.message,
    });
    const status = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    return reply
      .code(status)
      .type('application/json')
      .send({ message: err.message || 'Belső szerverhiba' });
  });

  return app;
}