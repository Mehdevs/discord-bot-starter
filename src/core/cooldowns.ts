export class CooldownManager {
  private readonly expiries = new Map<string, number>();

  constructor(private readonly now: () => number = Date.now) {}

  consume(bucket: string, userId: string, seconds: number): number {
    if (seconds <= 0) return 0;
    const key = `${bucket}:${userId}`;
    const current = this.now();
    const expiresAt = this.expiries.get(key);
    if (expiresAt !== undefined && expiresAt > current) return expiresAt - current;
    this.expiries.set(key, current + seconds * 1000);
    return 0;
  }

  reset(bucket: string, userId: string): void {
    this.expiries.delete(`${bucket}:${userId}`);
  }

  sweep(): number {
    const current = this.now();
    let removed = 0;
    for (const [key, expiresAt] of this.expiries) {
      if (expiresAt <= current) {
        this.expiries.delete(key);
        removed++;
      }
    }
    return removed;
  }

  get size(): number {
    return this.expiries.size;
  }
}
