import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../config';
import type { ChannelInfo } from '../../shared/types';
import { ONLINE_STREAM_CHANNELS } from '../config/onlineStreamChannels';
import { cachePath } from '../config';
import { writeFileAtomically } from '../utils/files';

interface OnlineChannel {
  name?: unknown;
  type?: unknown;
  url?: unknown;
  tvgId?: unknown;
  tvgLogo?: unknown;
  group?: unknown;
}

export interface OnlineStreamSource {
  channel: ChannelInfo;
  sourceUrl: string;
  type: 'player' | 'direct';
}

function configPath(): string {
  const configured = process.env.ONLINE_STREAM_CHANNELS_FILE;
  if (configured) return configured;
  const runtime = '/app/online-stream-config/channels.js';
  return fs.existsSync(runtime) ? runtime : path.resolve(process.cwd(), 'iptv-online-stream/config/channels.js');
}

export function listOnlineStreamSources(_config: AppConfig): OnlineStreamSource[] {
  const file = configPath();
  if (!fs.existsSync(file)) {
    return ONLINE_STREAM_CHANNELS.map((entry) => ({
      channel: toChannelInfo(entry),
      sourceUrl: entry.url,
      type: entry.type,
    }));
  }
  try {
    delete require.cache[require.resolve(file)];
    const loaded = require(file) as { CHANNELS?: OnlineChannel[] };
    return (loaded.CHANNELS ?? []).flatMap((channel) => {
      const name = typeof channel.name === 'string' ? channel.name.trim() : '';
      const url = typeof channel.url === 'string' ? channel.url.trim() : '';
      if (!name || !url) return [];
      return [{
        channel: toChannelInfo({ name, url, tvgId: typeof channel.tvgId === 'string' ? channel.tvgId : undefined, tvgLogo: typeof channel.tvgLogo === 'string' ? channel.tvgLogo : undefined, group: typeof channel.group === 'string' ? channel.group : undefined }),
        sourceUrl: url,
        type: channel.type === 'direct' ? 'direct' : 'player',
      }];
    });
  } catch {
    return ONLINE_STREAM_CHANNELS.map((entry) => ({
      channel: toChannelInfo(entry),
      sourceUrl: entry.url,
      type: entry.type,
    }));
  }
}

export function listOnlineStreamChannels(config: AppConfig): ChannelInfo[] {
  try {
    const cached = JSON.parse(fs.readFileSync(cachePath(config.dataDir, 'online-stream.json'), 'utf8')) as { channels?: ChannelInfo[] };
    if (Array.isArray(cached.channels)) return cached.channels;
  } catch { }
  return [];
}

export function getOnlineStreamSnapshot(config: AppConfig): { channels: ChannelInfo[]; loadedAt: string | null } {
  try {
    const cached = JSON.parse(fs.readFileSync(cachePath(config.dataDir, 'online-stream.json'), 'utf8')) as {
      channels?: ChannelInfo[];
      loadedAt?: string;
    };
    if (Array.isArray(cached.channels)) {
      return { channels: cached.channels, loadedAt: cached.loadedAt ?? null };
    }
  } catch { }
  return { channels: [], loadedAt: null };
}

export function saveOnlineStreamChannels(config: AppConfig, channels: ChannelInfo[]): void {
  writeFileAtomically(
    cachePath(config.dataDir, 'online-stream.json'),
    JSON.stringify({ loadedAt: new Date().toISOString(), channels }),
  );
}

function toChannelInfo(channel: { name: string; url: string; tvgId?: string; tvgLogo?: string; group?: string }): ChannelInfo {
  return {
        key: `online-stream:${channel.tvgId || channel.name}`,
        tvgId: channel.tvgId || null,
        name: channel.name,
        logo: channel.tvgLogo || null,
        url: channel.url,
        groupTitle: channel.group || 'onlinestream.live',
        userAgent: null,
        referrer: null,
        vlcOpts: [],
        valid: false,
        country: 'hu',
      };
}
