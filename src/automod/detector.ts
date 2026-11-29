import type { AutoModRule, AutoModSettings } from '../database/index.js';

const linkPattern = /https?:\/\/[^\s<>()]+|www\.[^\s<>()]+/giu;

function domainMatches(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

export function detectFilteredLink(
  content: string,
  allowedDomains: string[],
  blockedDomains: string[]
): boolean {
  const links = content.match(linkPattern) ?? [];
  for (const rawLink of links) {
    const candidate = rawLink.replace(/[),.!?;:]+$/u, '');
    let url: URL;
    try {
      url = new URL(candidate.startsWith('www.') ? `https://${candidate}` : candidate);
    } catch {
      continue;
    }

    const hostname = url.hostname.toLowerCase();
    if (blockedDomains.some(domain => domainMatches(hostname, domain))) return true;
    if (
      allowedDomains.length > 0
      && !allowedDomains.some(domain => domainMatches(hostname, domain))
    ) return true;
  }
  return false;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

export function containsProhibitedWord(content: string, words: string[]): boolean {
  return words.some(word => {
    const normalized = word.trim();
    if (!normalized) return false;
    const pattern = new RegExp(
      `(^|[^\\p{L}\\p{N}_])${escapeRegExp(normalized)}(?=$|[^\\p{L}\\p{N}_])`,
      'iu'
    );
    return pattern.test(content);
  });
}

export function exceedsCapsThreshold(content: string, ratio: number, minLength: number): boolean {
  const letters = Array.from(content).filter(character => /\p{L}/u.test(character));
  if (letters.length < minLength) return false;
  const uppercaseCount = letters.filter(character =>
    character.toLocaleUpperCase() === character
    && character.toLocaleLowerCase() !== character
  ).length;
  return uppercaseCount / letters.length >= ratio;
}

export function exceedsMentionThreshold(mentionCount: number, threshold: number): boolean {
  return mentionCount >= threshold;
}

export function countMessageMentions(content: string): number {
  return content.match(/<@!?[0-9]{17,20}>|<@&[0-9]{17,20}>|@(everyone|here)\b/giu)?.length ?? 0;
}

export function detectContentRule(
  content: string,
  mentionCount: number,
  settings: AutoModSettings
): AutoModRule | undefined {
  if (
    settings.linksEnabled
    && detectFilteredLink(content, settings.allowedDomains, settings.blockedDomains)
  ) return 'links';
  if (settings.wordsEnabled && containsProhibitedWord(content, settings.prohibitedWords)) return 'words';
  if (settings.capsEnabled && exceedsCapsThreshold(content, settings.capsRatio, settings.capsMinLength)) return 'caps';
  if (settings.mentionsEnabled && exceedsMentionThreshold(mentionCount, settings.mentionThreshold)) return 'mentions';
  return undefined;
}

export class SpamTracker {
  private readonly messageTimes = new Map<string, number[]>();

  record(
    guildId: string,
    userId: string,
    timestamp: number,
    threshold: number,
    windowSeconds: number
  ): boolean {
    const key = `${guildId}:${userId}`;
    const cutoff = timestamp - windowSeconds * 1000;
    const recent = (this.messageTimes.get(key) ?? []).filter(time => time > cutoff);
    recent.push(timestamp);
    this.messageTimes.set(key, recent);

    if (this.messageTimes.size > 5000) {
      const oldestKey = this.messageTimes.keys().next().value as string | undefined;
      if (oldestKey && oldestKey !== key) this.messageTimes.delete(oldestKey);
    }
    return recent.length >= threshold;
  }
}

export class AutoModActionGuard {
  private readonly cooldowns = new Map<string, number>();
  private readonly activeMessages = new Set<string>();

  claim(guildId: string, userId: string, messageId: string, now: number): boolean {
    const messageKey = `${guildId}:${messageId}`;
    const userKey = `${guildId}:${userId}`;
    if (this.activeMessages.has(messageKey) || (this.cooldowns.get(userKey) ?? 0) > now) return false;
    this.activeMessages.add(messageKey);
    this.cooldowns.set(userKey, now + 15_000);

    if (this.cooldowns.size > 5000) {
      const oldestKey = this.cooldowns.keys().next().value as string | undefined;
      if (oldestKey && oldestKey !== userKey) this.cooldowns.delete(oldestKey);
    }
    return true;
  }

  release(guildId: string, messageId: string): void {
    this.activeMessages.delete(`${guildId}:${messageId}`);
  }
}

export function messageIsExempt(
  channelId: string,
  memberRoleIds: string[],
  exemptions: Array<{ entity_type: 'role' | 'channel'; entity_id: string }>
): boolean {
  return exemptions.some(exemption =>
    exemption.entity_type === 'channel'
      ? exemption.entity_id === channelId
      : memberRoleIds.includes(exemption.entity_id)
  );
}
