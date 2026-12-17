export function parseOptions(raw: string): string[] {
  return [...new Set(raw.split('|').map((o) => o.trim()).filter(Boolean))];
}

export function tally(optionCount: number, votes: readonly number[]): number[] {
  const counts = Array.from({ length: optionCount }, () => 0);
  for (const index of votes) {
    if (Number.isInteger(index) && index >= 0 && index < optionCount) counts[index] = (counts[index] ?? 0) + 1;
  }
  return counts;
}

export function progressBar(count: number, total: number, width = 12): string {
  const filled = total === 0 ? 0 : Math.round((count / total) * width);
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

export function renderResults(options: readonly string[], counts: readonly number[]): string {
  const total = counts.reduce((sum, n) => sum + n, 0);
  return options
    .map((option, i) => {
      const count = counts[i] ?? 0;
      const percent = total === 0 ? 0 : Math.round((count / total) * 100);
      return `**${i + 1}. ${option}**\n\`${progressBar(count, total)}\` ${count} (${percent}%)`;
    })
    .join('\n');
}
