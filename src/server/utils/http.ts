import fs from 'node:fs';
import os from 'node:os';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { USER_AGENT } from '../config';



const DEFAULT_TIMEOUT_MS = 20_000;

export async function fetchText(
  url: string,
  opts: { timeoutMs?: number; headers?: Record<string, string>; maxBytes?: number } = {},
): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT, ...opts.headers },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText} letöltéskor: ${url}`);
    }
    const contentLength = Number(res.headers.get('content-length') || 0);
    if (opts.maxBytes && contentLength > opts.maxBytes) {
      throw new Error(`Válasz túl nagy (${contentLength} bájt), max ${opts.maxBytes}`);
    }
    const text = await res.text();
    if (opts.maxBytes && text.length > opts.maxBytes) {
      throw new Error(`Válasz túl nagy (${text.length} bájt), max ${opts.maxBytes}`);
    }
    return text;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Időtúllépés (${timeoutMs} ms): ${url}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson<T>(
  url: string,
  opts: { timeoutMs?: number; headers?: Record<string, string> } = {},
): Promise<T> {
  const text = await fetchText(url, {
    ...opts,
    headers: { accept: 'application/json', ...opts.headers },
    maxBytes: 5_000_000,
  });
  return JSON.parse(text) as T;
}


export async function downloadGzipToFile(
  url: string,
  destPath: string,
  timeoutMs = 180_000,
): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT, 'Accept-Encoding': 'gzip' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText} EPG letöltéskor: ${url}`);
    }
    const body = res.body;
    if (!body) throw new Error(`Üres válasz: ${url}`);
    const source = Readable.fromWeb(body as never);
    const dest = fs.createWriteStream(destPath);
    await pipeline(source, zlib.createGunzip(), dest);
    return fs.statSync(destPath).size;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Időtúllépés (${timeoutMs} ms) EPG letöltéskor: ${url}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}


export function detectContainerIp(): string {
  const nets = os.networkInterfaces();
  const candidates: string[] = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] ?? []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      candidates.push(net.address);
    }
  }
  if (candidates.length === 0) return '127.0.0.1';
  
  const privateFirst = candidates.find((ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip));
  return privateFirst ?? candidates[0];
}

