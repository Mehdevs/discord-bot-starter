import { describe, expect, it } from 'vitest';
import { defaultGuildConfig } from '../src/config/guild.js';
import {
  capsRatio,
  evaluateMessage,
  findInviteCodes,
  isExcessiveCaps,
  SpamTracker,
  type AutomodConfig,
  type MessageInput,
} from '../src/modules/automod/rules.js';

const config = (patch: (c: AutomodConfig) => void = () => undefined): AutomodConfig => {
  const c = structuredClone(defaultGuildConfig().automod);
  patch(c);
  return c;
};

const message = (content: string, overrides: Partial<MessageInput> = {}): MessageInput => ({
  guildId: 'g',
  channelId: 'c',
  authorId: 'u',
  content,
  roleIds: [],
  privileged: false,
  ...overrides,
});

describe('invite detection', () => {
  it.each([
    ['join discord.gg/abc123 now', ['abc123']],
    ['https://discord.com/invite/Cool-Server', ['cool-server']],
    ['http://www.discordapp.com/invite/xyz', ['xyz']],
    ['dsc.gg/promo and discord.gg/two', ['promo', 'two']],
    ['no links here, discord is cool', []],
    ['https://example.com/discord.gg', []],
  ])('%s', (content, expected) => {
    expect(findInviteCodes(content)).toEqual(expected);
  });
});

describe('caps detection', () => {
  it('ignores mentions, custom emojis, URLs and non-cased scripts', () => {
    expect(capsRatio('<@123456789> <:KEK:123> https://EXAMPLE.COM ok').ratio).toBe(0);
    expect(capsRatio('日本語のテキスト').letters).toBe(0);
  });

  it('flags long shouting but not short acronyms', () => {
    const opts = { minLength: 12, maxRatio: 0.7 };
    expect(isExcessiveCaps('WHY IS NOBODY ANSWERING ME', opts)).toBe(true);
    expect(isExcessiveCaps('LOL OK', opts)).toBe(false);
    expect(isExcessiveCaps('I love the new NASA photos today', opts)).toBe(false);
    expect(isExcessiveCaps('ÇA SUFFIT MAINTENANT VRAIMENT', opts)).toBe(true);
  });
});

describe('SpamTracker', () => {
  it('flags bursts inside the interval only', () => {
    let now = 0;
    const tracker = new SpamTracker(() => now);
    for (let i = 0; i < 3; i++) expect(tracker.record('k', 3, 1_000)).toBe(false);
    expect(tracker.record('k', 3, 1_000)).toBe(true);
    tracker.clear('k');
    for (let i = 0; i < 10; i++) {
      now += 500;
      expect(tracker.record('slow', 3, 1_000)).toBe(false);
    }
  });

  it('sweeps idle keys', () => {
    let now = 0;
    const tracker = new SpamTracker(() => now);
    tracker.record('a', 5, 1_000);
    now = 10_000;
    tracker.record('b', 5, 1_000);
    tracker.sweep(5_000);
    expect(tracker.size).toBe(1);
  });
});

describe('evaluateMessage', () => {
  it('returns null for a normal message', () => {
    expect(evaluateMessage(message('hello there'), config(), new SpamTracker())).toBeNull();
  });

  it('detects foreign invites but allows the server own codes', () => {
    const tracker = new SpamTracker();
    expect(evaluateMessage(message('discord.gg/other'), config(), tracker)).toEqual({ rule: 'invites', detail: 'other' });
    expect(evaluateMessage(message('discord.gg/OURS'), config(), tracker, ['ours'])).toBeNull();
    const strict = config((c) => (c.invites.allowOwnGuild = false));
    expect(evaluateMessage(message('discord.gg/ours'), strict, tracker, ['ours'])?.rule).toBe('invites');
  });

  it('only checks caps when the rule is enabled', () => {
    const shouting = message('THIS IS A VERY LOUD MESSAGE');
    expect(evaluateMessage(shouting, config(), new SpamTracker())).toBeNull();
    expect(evaluateMessage(shouting, config((c) => (c.caps.enabled = true)), new SpamTracker())).toEqual({ rule: 'caps' });
  });

  it('detects spam per user and resets after a hit', () => {
    const tracker = new SpamTracker(() => 0);
    const cfg = config((c) => (c.spam.maxMessages = 2));
    expect(evaluateMessage(message('a'), cfg, tracker)).toBeNull();
    expect(evaluateMessage(message('b'), cfg, tracker)).toBeNull();
    expect(evaluateMessage(message('a', { authorId: 'other' }), cfg, tracker)).toBeNull();
    expect(evaluateMessage(message('c'), cfg, tracker)).toEqual({ rule: 'spam' });
    expect(evaluateMessage(message('d'), cfg, tracker)).toBeNull();
  });

  it('skips privileged members, exempt roles and exempt channels', () => {
    const cfg = config((c) => {
      c.exemptRoleIds = ['vip'];
      c.exemptChannelIds = ['ads'];
    });
    const tracker = new SpamTracker();
    expect(evaluateMessage(message('discord.gg/x', { privileged: true }), cfg, tracker)).toBeNull();
    expect(evaluateMessage(message('discord.gg/x', { roleIds: ['vip'] }), cfg, tracker)).toBeNull();
    expect(evaluateMessage(message('discord.gg/x', { channelId: 'ads' }), cfg, tracker)).toBeNull();
  });

  it('respects disabled rules', () => {
    const cfg = config((c) => {
      c.invites.enabled = false;
      c.spam.enabled = false;
    });
    expect(evaluateMessage(message('discord.gg/x'), cfg, new SpamTracker())).toBeNull();
  });
});
