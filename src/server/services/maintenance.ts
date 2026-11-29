import type { Db } from '../db/database';
import type { AppConfig } from '../config';
import { listSelected, updateSelected, replaceDeadSelectedUrl } from '../db/channelsRepo';
import { fetchCountryPlaylist } from './iptvSource';
import { validateStream } from './streamValidator';
import { mapLimit } from '../utils/concurrency';
import { logger } from '../utils/log';
import type { SelectedRefreshResult } from '../../shared/types';
import { saveSnapshot } from '../db/snapshotRepo';
import { normalizeChannelName } from '../utils/normalize';


export async function refreshSelectedStreams(
  db: Db,
  config: AppConfig,
): Promise<SelectedRefreshResult> {
  const channels = listSelected(db, false);
  let ok = 0;
  let failed = 0;
  let deactivated = 0;

  await mapLimit(channels, config.streamValidateConcurrency, async (ch) => {
    const valid = await validateStream({
      url: ch.url,
      userAgent: ch.userAgent,
      referrer: ch.referrer,
      timeoutMs: config.streamValidateTimeoutMs,
    });
    const nowIso = new Date().toISOString();
    updateSelected(db, ch.id, {
      lastValidated: nowIso,
      lastValid: valid ? 1 : 0,
      active: valid ? 1 : 0,
    });
    if (valid) ok += 1;
    else {
      failed += 1;
      if (ch.active === 1) deactivated += 1;
    }
  });

  logger.info(`Kiválasztott csatornák újraellenőrizve: ${ok} élő, ${failed} nem elérhető`);
  return { ok, failed, total: channels.length, deactivated };
}

export async function recoverInactiveStreams(db: Db, config: AppConfig): Promise<number> {
  const selected = listSelected(db, false);
  const inactive = selected.filter((channel) => channel.active === 0);
  let recovered = 0;
  const byCountry = new Map<string, typeof inactive>();
  for (const channel of inactive) {
    const list = byCountry.get(channel.country) ?? [];
    list.push(channel);
    byCountry.set(channel.country, list);
  }
  // Scheduled M3U generation must refresh the source lists even when every
  // selected stream is active; otherwise the channel page and change log age forever.
  const countries = new Set(selected.filter((channel) => !channel.sourceKey.startsWith('online-stream:'))
    .map((channel) => channel.country));
  for (const country of countries) {
    let playlist;
    try {
      playlist = await fetchCountryPlaylist(config, country, true, db);
      saveSnapshot(db, country, playlist);
    } catch (error) {
      logger.warn(`Inaktív csatornák helyreállítása sikertelen: ${country}`, {
        error: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    const channels = byCountry.get(country) ?? [];
    for (const channel of channels) {
      const candidates = playlist.filter((item) =>
        item.key === channel.sourceKey || normalizeChannelName(item.name) === normalizeChannelName(channel.name),
      );
      for (const candidate of candidates) {
        const valid = await validateStream({
          url: candidate.url,
          userAgent: candidate.userAgent,
          referrer: candidate.referrer,
          timeoutMs: config.streamValidateTimeoutMs,
        });
        if (valid && replaceDeadSelectedUrl(db, channel.sourceKey, candidate.url)) {
          updateSelected(db, channel.id, { active: 1, lastValid: 1, lastValidated: new Date().toISOString() });
          recovered += 1;
          break;
        }
      }
    }
  }
  if (recovered > 0) logger.info(`Inaktív csatornák helyreállítva: ${recovered}`);
  return recovered;
}
