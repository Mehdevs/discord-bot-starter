import { describe, expect, it } from 'vitest';
import { CaseRepository } from '../src/modules/moderation/cases.js';
import {
  CustomCommandStore,
  MAX_COMMANDS_PER_GUILD,
  normalizeName,
  parseTrigger,
  renderResponse,
} from '../src/modules/customCommands/store.js';
import { parseOptions, progressBar, renderResults, tally } from '../src/modules/polls/tally.js';
import { GUILD_ID, memoryDb, OTHER_ID, USER_ID } from './helpers.js';

describe('CaseRepository', () => {
  it('stores history newest first and counts active warnings', () => {
    const repo = new CaseRepository(memoryDb());
    const base = { guildId: GUILD_ID, userId: USER_ID, moderatorId: OTHER_ID, durationMs: null };
    const warn = repo.create({ ...base, action: 'warn', reason: 'spam' });
    repo.create({ ...base, action: 'timeout', reason: 'flood', durationMs: 60_000 });
    repo.create({ ...base, action: 'automod', reason: 'invite' });
    expect(repo.history(GUILD_ID, USER_ID).map((c) => c.action)).toEqual(['automod', 'timeout', 'warn']);
    expect(repo.activeWarnings(GUILD_ID, USER_ID)).toBe(2);
    expect(repo.deactivate(GUILD_ID, warn.id)).toBe(true);
    expect(repo.deactivate(GUILD_ID, warn.id)).toBe(false);
    expect(repo.activeWarnings(GUILD_ID, USER_ID)).toBe(1);
  });

  it('only revokes warnings within the same guild', () => {
    const repo = new CaseRepository(memoryDb());
    const ban = repo.create({ guildId: GUILD_ID, userId: USER_ID, moderatorId: OTHER_ID, action: 'ban', reason: null, durationMs: null });
    const warn = repo.create({ guildId: GUILD_ID, userId: USER_ID, moderatorId: OTHER_ID, action: 'warn', reason: null, durationMs: null });
    expect(repo.deactivate(GUILD_ID, ban.id)).toBe(false);
    expect(repo.deactivate('999999999999999999', warn.id)).toBe(false);
  });
});

describe('polls', () => {
  it('parses, dedupes and trims options', () => {
    expect(parseOptions(' Pizza | Sushi || pizza | Pizza ')).toEqual(['Pizza', 'Sushi', 'pizza']);
  });

  it('tallies votes and ignores out-of-range indexes', () => {
    expect(tally(3, [0, 0, 2, 5, -1, 1.5])).toEqual([2, 0, 1]);
  });

  it('renders bars and percentages', () => {
    expect(progressBar(0, 0, 4)).toBe('░░░░');
    expect(progressBar(1, 2, 4)).toBe('██░░');
    const text = renderResults(['Yes', 'No'], [3, 1]);
    expect(text).toContain('**1. Yes**');
    expect(text).toContain('3 (75%)');
    expect(text).toContain('1 (25%)');
  });
});

describe('custom commands', () => {
  it('normalizes names', () => {
    expect(normalizeName(' Rules ')).toBe('rules');
    expect(normalizeName('faq_2-b')).toBe('faq_2-b');
    expect(normalizeName('-bad')).toBeNull();
    expect(normalizeName('has space')).toBeNull();
    expect(normalizeName('x'.repeat(33))).toBeNull();
  });

  it('parses chat triggers', () => {
    expect(parseTrigger('!rules please now', '!')).toEqual({ name: 'rules', args: 'please now' });
    expect(parseTrigger('?? faq', '??')).toEqual({ name: 'faq', args: '' });
    expect(parseTrigger('hello !rules', '!')).toBeNull();
    expect(parseTrigger('!', '!')).toBeNull();
  });

  it('renders only known variables', () => {
    expect(
      renderResponse('Hi {user} in {server}/{channel}: {args} {unknown}', {
        user: '<@1>',
        username: 'a',
        server: 'S',
        channel: '#c',
        args: 'x',
      }),
    ).toBe('Hi <@1> in S/#c: x {unknown}');
  });

  it('creates, updates, searches and enforces the limit', () => {
    const store = new CustomCommandStore(memoryDb());
    expect(store.upsert(GUILD_ID, 'rules', 'Be nice', USER_ID)).toBe('created');
    expect(store.upsert(GUILD_ID, 'rules', 'Be very nice', USER_ID)).toBe('updated');
    expect(store.use(GUILD_ID, 'rules')).toMatchObject({ response: 'Be very nice', uses: 1 });
    store.upsert(GUILD_ID, 'r_x', '1', USER_ID);
    store.upsert(GUILD_ID, 'rax', '2', USER_ID);
    expect(store.search(GUILD_ID, 'r_')).toEqual(['r_x']);
    expect(store.search(GUILD_ID, 'r')).toEqual(['r_x', 'rax', 'rules']);
    for (let i = store.count(GUILD_ID); i < MAX_COMMANDS_PER_GUILD; i++) store.upsert(GUILD_ID, `c${i}`, '-', USER_ID);
    expect(store.upsert(GUILD_ID, 'overflow', '-', USER_ID)).toBe('limit');
    expect(store.upsert(GUILD_ID, 'rules', 'still editable', USER_ID)).toBe('updated');
    expect(store.remove(GUILD_ID, 'rules')).toBe(true);
    expect(store.get(GUILD_ID, 'rules')).toBeNull();
  });
});
