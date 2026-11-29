import type { EpgAutoAssignResult, EpgChannelStatus, SelectedChannel } from '../../shared/types';
import { listEpgInventory, type EpgInventoryEntry } from '../db/epgRepo';
import type { Db } from '../db/database';
import { listSelected, updateSelected } from '../db/channelsRepo';

// Deliberately exact after formatting normalization: no substring/fuzzy matches.
// Keep channel numbers, + and regional variants to avoid assigning a different guide.
export function epgNameKey(value: string, country: string): string {
  const code = country.toUpperCase();
  return value
    .replace(/@.*$/, '')
    .replace(new RegExp(`\\.${code}$`, 'i'), '')
    .replace(new RegExp(`^${code}\\s*-\\s*`, 'i'), '')
    .replace(new RegExp(`^${code}(?=[A-Z0-9a-z])`), '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(?:hd|uhd|fhd|sd|4k)\b/g, '')
    .replace(/\+/g, ' plus ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]/g, '');
}

export function checkChannelEpg(
  channel: SelectedChannel,
  inventory: EpgInventoryEntry[],
): EpgChannelStatus {
  const epgId = channel.epgId?.trim() || null;
  const result: EpgChannelStatus = {
    channelId: channel.id,
    name: channel.customName || channel.name,
    epgId,
    state: 'unconfigured',
    candidates: [],
  };
  if (channel.epgIgnored) return { ...result, state: 'ignored' };
  if (!epgId) return result;
  const exact = inventory.find((entry) => entry.id === epgId);
  if (exact) {
    return { ...result, state: exact.programmeCount === 0 ? 'no_programmes' : 'ok' };
  }
  const sameCountry = inventory.filter((entry) => entry.country.toUpperCase() === channel.country.toUpperCase());
  if (!sameCountry.length) return { ...result, state: 'unknown' };
  return { ...result, state: 'missing', candidates: findEpgCandidates(channel, inventory).map((entry) => entry.id) };
}

export function findEpgCandidates(channel: SelectedChannel, inventory: EpgInventoryEntry[]): EpgInventoryEntry[] {
  const sameCountry = inventory.filter((entry) => entry.country.toUpperCase() === channel.country.toUpperCase());
  const match = (value: string) => {
    const key = epgNameKey(value, channel.country);
    return key ? sameCountry.filter((entry) => epgNameKey(entry.id, channel.country) === key ||
      (entry.displayName && epgNameKey(entry.displayName, channel.country) === key)) : [];
  };
  if (channel.epgId) {
    // Respect deliberate cross-country assignments, including when that guide disappears.
    const suffix = /\.([a-z]{2})$/i.exec(channel.epgId)?.[1];
    if (suffix && suffix.toUpperCase() !== channel.country.toUpperCase()) return [];
    const byOldId = match(channel.epgId);
    if (byOldId.length) return byOldId;
  }
  return match(channel.customName || channel.name);
}

// Invoked only by the editor button. Generating or inspecting EPG never changes saved IDs.
export function autoAssignEpgIds(db: Db): EpgAutoAssignResult {
  const inventory = listEpgInventory(db);
  const result: EpgAutoAssignResult = { updated: [], unresolved: [], unchanged: 0 };
  db.transaction(() => {
    for (const channel of listSelected(db, true)) {
      const status = checkChannelEpg(channel, inventory);
      if (status.state === 'ignored' || status.state === 'ok' || status.state === 'no_programmes') {
        result.unchanged++;
        if (status.state === 'no_programmes') result.unresolved.push(status);
        continue;
      }
      const candidates = findEpgCandidates(channel, inventory);
      if (candidates.length !== 1) {
        result.unresolved.push({ ...status, candidates: candidates.map((entry) => entry.id) });
        continue;
      }
      const epgId = candidates[0].id;
      updateSelected(db, channel.id, { epgId });
      result.updated.push({ channelId: channel.id, name: status.name, previousId: channel.epgId, epgId });
      if (candidates[0].programmeCount === 0) {
        result.unresolved.push(checkChannelEpg({ ...channel, epgId }, inventory));
      }
    }
  })();
  return result;
}
