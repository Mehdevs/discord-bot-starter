import { describe, expect, it } from 'vitest';
import { drawWinners } from '../src/modules/giveaways/draw.js';
import { GiveawayRepository } from '../src/modules/giveaways/repository.js';
import { GUILD_ID, memoryDb } from './helpers.js';

const seeded = (seed: number) => {
  let state = seed;
  return (max: number) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state % max;
  };
};

describe('drawWinners', () => {
  const entries = Array.from({ length: 50 }, (_, i) => `user${i}`);

  it('returns the requested number of unique winners from the pool', () => {
    const winners = drawWinners(entries, 5);
    expect(winners).toHaveLength(5);
    expect(new Set(winners).size).toBe(5);
    winners.forEach((w) => expect(entries).toContain(w));
  });

  it('is deterministic with an injected random source', () => {
    expect(drawWinners(entries, 3, { random: seeded(42) })).toEqual(drawWinners(entries, 3, { random: seeded(42) }));
  });

  it('caps winners at the number of unique entrants', () => {
    expect(drawWinners(['a', 'b', 'a'], 10).sort()).toEqual(['a', 'b']);
    expect(drawWinners([], 3)).toEqual([]);
    expect(drawWinners(['a'], 0)).toEqual([]);
  });

  it('excludes previous winners on reroll', () => {
    const rerolled = drawWinners(['a', 'b', 'c'], 3, { exclude: ['a', 'b'] });
    expect(rerolled).toEqual(['c']);
  });

  it('gives every entrant a fair chance', () => {
    const counts = new Map<string, number>();
    const pool = ['a', 'b', 'c', 'd'];
    for (let i = 0; i < 8_000; i++) {
      const [winner] = drawWinners(pool, 1);
      counts.set(winner as string, (counts.get(winner as string) ?? 0) + 1);
    }
    for (const id of pool) {
      expect(counts.get(id)).toBeGreaterThan(1_700);
      expect(counts.get(id)).toBeLessThan(2_300);
    }
  });
});

describe('GiveawayRepository', () => {
  const setup = () => {
    const repo = new GiveawayRepository(memoryDb());
    const giveaway = repo.create({ guildId: GUILD_ID, channelId: 'c', hostId: 'h', prize: 'Nitro', winnerCount: 1, endsAt: 1_000 });
    repo.attachMessage(giveaway.id, 'm1');
    return { repo, giveaway };
  };

  it('toggles entries', () => {
    const { repo, giveaway } = setup();
    expect(repo.toggleEntry(giveaway.id, 'u1')).toBe('joined');
    expect(repo.toggleEntry(giveaway.id, 'u2')).toBe('joined');
    expect(repo.toggleEntry(giveaway.id, 'u1')).toBe('left');
    expect(repo.entries(giveaway.id)).toEqual(['u2']);
    expect(repo.countEntries(giveaway.id)).toBe(1);
  });

  it('lists due giveaways and finishes them exactly once', () => {
    const { repo, giveaway } = setup();
    expect(repo.due(999)).toHaveLength(0);
    expect(repo.due(1_000).map((g) => g.id)).toEqual([giveaway.id]);
    expect(repo.finish(giveaway.id, ['u1'])).toBe(true);
    expect(repo.finish(giveaway.id, ['u2'])).toBe(false);
    expect(repo.getByMessage(GUILD_ID, 'm1')).toMatchObject({ ended: true, winners: ['u1'] });
    expect(repo.due(5_000)).toHaveLength(0);
  });

  it('scopes message lookups to the guild', () => {
    const { repo } = setup();
    expect(repo.getByMessage('999999999999999999', 'm1')).toBeNull();
  });
});
