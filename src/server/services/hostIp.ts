import type { AppConfig } from '../config';
import { detectContainerIp } from '../utils/http';
import type { Db } from '../db/database';
import { getSetting } from '../db/settingsRepo';


export function resolveServerIp(config: AppConfig, db: Db | null): string {
  const uiOverride = db ? (getSetting(db, 'server_ip_override') || '').trim() : '';
  if (uiOverride) return uiOverride;
  if (config.overrideHostIp) return config.overrideHostIp;
  return detectContainerIp();
}


export function buildUrls(serverIp: string, port: number): { m3uUrl: string; epgUrl: string } {
  const host = serverIp.includes(':') && !serverIp.startsWith('[') ? `[${serverIp}]` : serverIp;
  const base = `http://${host}:${port}`;
  return { m3uUrl: `${base}/iptv.m3u`, epgUrl: `${base}/epg.xml` };
}
