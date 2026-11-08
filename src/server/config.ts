import fs from 'node:fs';
import path from 'node:path';
import { isIP } from 'node:net';
import type { LogLevel } from './utils/log';



export interface AppConfig {
  port: number;
  host: string;
  dataDir: string;
  
  overrideHostIp?: string;
  
  streamValidateTimeoutMs: number;
  
  streamValidateConcurrency: number;
  
  playlistCacheMaxAgeMs: number;
  
  guideCacheMaxAgeMs: number;
  logLevel: LogLevel;
}

function intFromEnv(name: string, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

function logLevelFromEnv(value: string | undefined): LogLevel {
  return value === 'debug' || value === 'info' || value === 'warn' || value === 'error'
    ? value
    : 'info';
}

export function loadConfig(): AppConfig {
  const configuredHostIp = process.env.OVERRIDE_HOST_IP?.trim();
  return {
    port: intFromEnv('PORT', 9898, 1, 65_535),
    host: process.env.HOST || '0.0.0.0',
    dataDir: path.resolve(process.env.DATA_DIR || '/data'),
    overrideHostIp: configuredHostIp && isIP(configuredHostIp) ? configuredHostIp : undefined,
    streamValidateTimeoutMs: intFromEnv('STREAM_VALIDATE_TIMEOUT_MS', 8_000, 1),
    streamValidateConcurrency: intFromEnv('STREAM_VALIDATE_CONCURRENCY', 8, 1),
    playlistCacheMaxAgeMs: intFromEnv('PLAYLIST_CACHE_MAX_AGE_MIN', 30) * 60_000,
    guideCacheMaxAgeMs: intFromEnv('GUIDE_CACHE_MAX_AGE_HOURS', 6) * 3_600_000,
    logLevel: logLevelFromEnv(process.env.LOG_LEVEL),
  };
}

export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

export function cachePath(dataDir: string, ...parts: string[]): string {
  const full = path.join(dataDir, 'cache', ...parts);
  ensureDir(path.dirname(full));
  return full;
}
