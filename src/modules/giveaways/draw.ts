import { randomInt } from 'node:crypto';

export type RandomInt = (maxExclusive: number) => number;

export function drawWinners(
  entries: readonly string[],
  count: number,
  options: { exclude?: readonly string[]; random?: RandomInt } = {},
): string[] {
  const random = options.random ?? ((max: number) => randomInt(max));
  const excluded = new Set(options.exclude ?? []);
  const pool = [...new Set(entries)].filter((id) => !excluded.has(id));
  const target = Math.min(Math.max(0, Math.floor(count)), pool.length);
  for (let i = 0; i < target; i++) {
    const j = i + random(pool.length - i);
    [pool[i], pool[j]] = [pool[j] as string, pool[i] as string];
  }
  return pool.slice(0, target);
}
