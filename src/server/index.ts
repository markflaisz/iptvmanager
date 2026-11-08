import { loadConfig } from './config';
import { openDatabase } from './db/database';
import { setLogLevel, logger } from './utils/log';
import { buildApp, type RuntimeContext } from './app';
import { resolveServerIp } from './services/hostIp';
import { startSchedulers, stopSchedulers } from './services/scheduler';



const config = loadConfig();
setLogLevel(config.logLevel);

const db = openDatabase(config.dataDir);

const runtime: RuntimeContext = {
  config,
  db,
  restart: restartServer,
  restartSchedulers: () => startSchedulers({ config, db }),
};

let app = buildApp(runtime);

async function listen(): Promise<void> {
  await app.listen({ port: config.port, host: config.host });
  startSchedulers({ config, db });
  const ip = resolveServerIp(config, db);
  logger.info(
    `IPTV Manager elindult: http://${ip}:${config.port} (bind: ${config.host}:${config.port})`,
  );
}


async function restartServer(): Promise<{ serverIp: string }> {
  logger.info('Web szerver újraindítása...');
  stopSchedulers();
  try {
    await app.close();
  } catch (err) {
    logger.warn('A régi szerver leállítása közben hiba', {
      err: err instanceof Error ? err.message : err,
    });
  }
  app = buildApp(runtime);
  runtime.restart = restartServer;
  await listen();
  const ip = resolveServerIp(config, db);
  logger.info(`Szerver újraindítva; megjelenített IP: ${ip}`);
  return { serverIp: ip };
}

async function shutdown(signal: string): Promise<void> {
  logger.info(`${signal} fogadva, elegáns leállás...`);
  stopSchedulers();
  try {
    await app.close();
  } catch {
    
  }
  db.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGHUP', () => {
  logger.info('SIGHUP: webkiszolgáló újraindítása / IP újraérzékelés');
  restartServer().catch((err) =>
    logger.error('SIGHUP restart hiba', { err: err instanceof Error ? err.message : err }),
  );
});

listen().catch(async (err) => {
  logger.error('Indítási hiba', { err: err instanceof Error ? err.message : err });
  db.close();
  process.exit(1);
});
