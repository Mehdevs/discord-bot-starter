import { describe, expect, it, vi } from 'vitest';
import { CooldownManager } from '../src/core/cooldowns.js';
import { formatDuration, parseDuration } from '../src/core/duration.js';
import { createShutdown } from '../src/core/shutdown.js';
import { fakeLogger } from './helpers.js';

describe('parseDuration', () => {
  it.each([
    ['10s', 10_000],
    ['5m', 300_000],
    ['1h30m', 5_400_000],
    ['2d', 172_800_000],
    ['1w', 604_800_000],
    [' 1H 15M ', 4_500_000],
  ])('parses %s', (input, expected) => {
    expect(parseDuration(input)).toBe(expected);
  });

  it.each(['', 'abc', '10', '5x', '-5m', '0m', 'm5'])('rejects %j', (input) => {
    expect(parseDuration(input)).toBeNull();
  });

  it('formats durations compactly', () => {
    expect(formatDuration(5_400_000)).toBe('1h 30m');
    expect(formatDuration(90_061_000)).toBe('1d 1h 1m 1s');
    expect(formatDuration(0)).toBe('0s');
  });
});

describe('CooldownManager', () => {
  it('blocks repeated use until the window expires', () => {
    let now = 1_000;
    const cooldowns = new CooldownManager(() => now);
    expect(cooldowns.consume('ban', 'u1', 5)).toBe(0);
    now += 2_000;
    expect(cooldowns.consume('ban', 'u1', 5)).toBe(3_000);
    expect(cooldowns.consume('ban', 'u2', 5)).toBe(0);
    expect(cooldowns.consume('kick', 'u1', 5)).toBe(0);
    now += 3_000;
    expect(cooldowns.consume('ban', 'u1', 5)).toBe(0);
  });

  it('ignores zero-second cooldowns and sweeps expired entries', () => {
    let now = 0;
    const cooldowns = new CooldownManager(() => now);
    expect(cooldowns.consume('x', 'u', 0)).toBe(0);
    expect(cooldowns.size).toBe(0);
    cooldowns.consume('x', 'u', 1);
    cooldowns.consume('y', 'u', 10);
    now = 5_000;
    expect(cooldowns.sweep()).toBe(1);
    expect(cooldowns.size).toBe(1);
  });
});

describe('createShutdown', () => {
  it('runs every step once, even when one fails, then exits', async () => {
    const order: string[] = [];
    const exit = vi.fn();
    const logger = fakeLogger();
    const shutdown = createShutdown(
      [
        { name: 'a', run: () => void order.push('a') },
        { name: 'b', run: () => { throw new Error('boom'); } },
        { name: 'c', run: async () => void order.push('c') },
      ],
      logger,
      exit,
    );
    await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')]);
    expect(order).toEqual(['a', 'c']);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it('forces exit when a step hangs', async () => {
    vi.useFakeTimers();
    const exit = vi.fn();
    const shutdown = createShutdown([{ name: 'hang', run: () => new Promise(() => undefined) }], fakeLogger(), exit, 1_000);
    void shutdown('SIGTERM');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(exit).toHaveBeenCalledWith(1);
    vi.useRealTimers();
  });
});
