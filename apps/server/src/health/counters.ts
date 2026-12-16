/**
 * The error counters of the health section (feature 8 data-model.md, Health counters): 24 hour
 * buckets each for server errors, app errors and failed push, kept in memory from the start of this
 * instance. A read sums the buckets newer than 24 hours.
 */
export type CounterName = "serverErrors" | "clientErrors" | "pushFailed";

const hour = 60 * 60 * 1000;
const hours = 24;

interface Bucket {
  /** The hour this bucket counts, as a whole number of hours since the epoch. */
  hour: number;
  count: number;
}

export class HealthCounters {
  readonly startedAt: number;
  private readonly buckets: Record<CounterName, Bucket[]> = {
    serverErrors: [],
    clientErrors: [],
    pushFailed: [],
  };

  constructor(startedAt: number = Date.now()) {
    this.startedAt = startedAt;
  }

  add(name: CounterName, n: number, now: number = Date.now()): void {
    if (n <= 0) return;
    const list = this.buckets[name];
    const current = Math.floor(now / hour);
    const last = list[list.length - 1];
    if (last && last.hour === current) last.count += n;
    else list.push({ hour: current, count: n });
    this.drop(list, current);
  }

  /** The sum over the last 24 hours. */
  sum(name: CounterName, now: number = Date.now()): number {
    const list = this.buckets[name];
    const current = Math.floor(now / hour);
    this.drop(list, current);
    return list.reduce((total, bucket) => total + bucket.count, 0);
  }

  /** The instance's start when it is less than 24 hours ago, otherwise null (spec edge case). */
  countedSince(now: number = Date.now()): number | null {
    return now - this.startedAt < hours * hour ? this.startedAt : null;
  }

  private drop(list: Bucket[], current: number): void {
    // A bucket counts while it is within the last 24 hourly buckets, this one included.
    while (list.length > 0 && list[0]!.hour <= current - hours) list.shift();
  }
}
