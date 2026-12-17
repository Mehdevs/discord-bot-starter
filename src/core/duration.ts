const UNITS: Record<string, number> = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

export function parseDuration(input: string): number | null {
  const normalized = input.trim().toLowerCase().replace(/\s+/g, '');
  if (!normalized || !/^(\d+[smhdw])+$/.test(normalized)) return null;
  let total = 0;
  for (const [, amount, unit] of normalized.matchAll(/(\d+)([smhdw])/g)) {
    total += Number(amount) * (UNITS[unit as string] ?? 0);
  }
  return total > 0 ? total : null;
}

export function formatDuration(ms: number): string {
  const parts: string[] = [];
  let remaining = Math.max(0, Math.round(ms / 1000));
  for (const [unit, seconds] of [
    ['d', 86_400],
    ['h', 3_600],
    ['m', 60],
    ['s', 1],
  ] as const) {
    const value = Math.floor(remaining / seconds);
    if (value > 0) parts.push(`${value}${unit}`);
    remaining -= value * seconds;
  }
  return parts.length ? parts.join(' ') : '0s';
}
