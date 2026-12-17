import type { GuildConfig } from '../../config/guild.js';

export type AutomodConfig = GuildConfig['automod'];
export type AutomodRule = 'spam' | 'invites' | 'caps';

export interface Violation {
  rule: AutomodRule;
  detail?: string;
}

export interface MessageInput {
  guildId: string;
  channelId: string;
  authorId: string;
  content: string;
  roleIds: readonly string[];
  privileged: boolean;
}

const INVITE_PATTERN =
  /(?:https?:\/\/)?(?:www\.)?(?:discord(?:app)?\.com\/invite|discord\.(?:gg|io|me|li)|dsc\.gg)\/([a-z0-9-]{2,32})/gi;

export function findInviteCodes(content: string): string[] {
  return [...content.matchAll(INVITE_PATTERN)].map((match) => (match[1] as string).toLowerCase());
}

export function capsRatio(content: string): { ratio: number; letters: number } {
  const cleaned = content
    .replace(/<a?:\w+:\d+>/g, '')
    .replace(/<[@#][!&]?\d+>/g, '')
    .replace(/https?:\/\/\S+/g, '');
  const letters = cleaned.match(/\p{L}/gu) ?? [];
  const casedLetters = letters.filter((ch) => ch.toLowerCase() !== ch.toUpperCase());
  if (!casedLetters.length) return { ratio: 0, letters: 0 };
  const upper = casedLetters.filter((ch) => ch === ch.toUpperCase()).length;
  return { ratio: upper / casedLetters.length, letters: casedLetters.length };
}

export function isExcessiveCaps(content: string, options: { minLength: number; maxRatio: number }): boolean {
  const { ratio, letters } = capsRatio(content);
  return letters >= options.minLength && ratio > options.maxRatio;
}

export class SpamTracker {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly now: () => number = Date.now) {}

  record(key: string, maxMessages: number, intervalMs: number): boolean {
    const current = this.now();
    const recent = (this.hits.get(key) ?? []).filter((at) => current - at < intervalMs);
    recent.push(current);
    this.hits.set(key, recent);
    return recent.length > maxMessages;
  }

  clear(key: string): void {
    this.hits.delete(key);
  }

  sweep(maxAgeMs: number): void {
    const current = this.now();
    for (const [key, stamps] of this.hits) {
      if (!stamps.some((at) => current - at < maxAgeMs)) this.hits.delete(key);
    }
  }

  get size(): number {
    return this.hits.size;
  }
}

export function isExempt(input: MessageInput, config: AutomodConfig): boolean {
  return (
    input.privileged ||
    config.exemptChannelIds.includes(input.channelId) ||
    input.roleIds.some((id) => config.exemptRoleIds.includes(id))
  );
}

export function evaluateMessage(
  input: MessageInput,
  config: AutomodConfig,
  tracker: SpamTracker,
  allowedInviteCodes: readonly string[] = [],
): Violation | null {
  if (isExempt(input, config)) return null;

  if (config.spam.enabled) {
    const key = `${input.guildId}:${input.authorId}`;
    if (tracker.record(key, config.spam.maxMessages, config.spam.intervalSeconds * 1000)) {
      tracker.clear(key);
      return { rule: 'spam' };
    }
  }

  if (config.invites.enabled) {
    const allowed = config.invites.allowOwnGuild ? allowedInviteCodes.map((c) => c.toLowerCase()) : [];
    const foreign = findInviteCodes(input.content).find((code) => !allowed.includes(code));
    if (foreign) return { rule: 'invites', detail: foreign };
  }

  if (config.caps.enabled && isExcessiveCaps(input.content, config.caps)) {
    return { rule: 'caps' };
  }

  return null;
}
