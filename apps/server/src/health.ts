import type { HealthResponse, HealthStatus } from "@muni/shared";
import type Database from "better-sqlite3";

export interface HealthResult {
  code: 200 | 503;
  body: HealthResponse;
}

export interface HealthOptions {
  version: string;
  /** Whether this instance holds the writer lease. Always true with `BACKUP_MODE=none`. */
  writerLease: () => boolean;
  /** Whether Litestream is replicating. Always true with `BACKUP_MODE=none`. */
  replicating: () => boolean;
  /** Whether the write gate is open. */
  mayWrite: () => boolean;
  /**
   * Whether another instance holds the writer lease now (ADR-022). Without it, a drained instance
   * is never reported dead.
   */
  othersHoldLease?: () => boolean;
  /** How long a drained instance waits for another to take the lease before it reports dead. */
  livenessWindowMs?: number;
  now?: () => number;
}

/**
 * The state behind `/health` (contracts/http-api.md). Ready means: restored, migrated, holding the
 * writer lease, a test write succeeds, and Litestream runs.
 */
export class Health {
  private status: HealthStatus = "starting";
  private restored = false;
  private drainedAt: number | undefined;
  private database: Database.Database | undefined;
  private readonly now: () => number;
  private readonly livenessWindowMs: number;

  constructor(private readonly options: HealthOptions) {
    this.now = options.now ?? Date.now;
    this.livenessWindowMs = options.livenessWindowMs ?? 60_000;
  }

  /** Called once the database is restored and migrated. */
  setRestored(database: Database.Database): void {
    this.database = database;
    this.restored = true;
  }

  setStatus(status: HealthStatus): void {
    if (status === "drained" && this.status !== "drained") this.drainedAt = this.now();
    if (status !== "drained") this.drainedAt = undefined;
    this.status = status;
  }

  getStatus(): HealthStatus {
    return this.status;
  }

  readiness(): HealthResult {
    const checks = {
      restored: this.restored,
      writable: this.isWritable(),
      writerLease: this.options.writerLease(),
      replicating: this.options.replicating(),
    };
    const healthy = this.status === "ok" && Object.values(checks).every(Boolean);
    return {
      code: healthy ? 200 : 503,
      body: { status: this.status, version: this.options.version, checks },
    };
  }

  /**
   * The liveness probe. Fails only when the instance has been drained for the liveness window and
   * no other instance holds the writer lease now, so the platform restarts it and it takes the free
   * lease (ADR-022). This covers a lost lease that nobody took, and a holder that took over and
   * then stopped.
   */
  liveness(): HealthResult {
    const ready = this.readiness();
    const abandoned =
      this.status === "drained" &&
      this.drainedAt !== undefined &&
      this.now() - this.drainedAt >= this.livenessWindowMs &&
      !(this.options.othersHoldLease?.() ?? true);
    return { code: abandoned ? 503 : 200, body: ready.body };
  }

  private isWritable(): boolean {
    const database = this.database;
    if (!database?.open || !this.options.mayWrite()) return false;
    try {
      database.exec("BEGIN IMMEDIATE; ROLLBACK;");
      return true;
    } catch {
      if (database.inTransaction) database.exec("ROLLBACK");
      return false;
    }
  }
}
