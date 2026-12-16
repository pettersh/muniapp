export class WriteNotAllowedError extends Error {
  override name = "WriteNotAllowedError";
  constructor() {
    super("This instance does not hold the writer lease and may not write to the database");
  }
}

/**
 * The single path for all database writes (ADR-022). Only the instance that holds the writer
 * lease may write. Every write in the server goes through `run`.
 */
export class WriteGate {
  private onWrite: ((now: number) => void) | undefined;

  constructor(private readonly mayWrite: () => boolean) {}

  /**
   * Called after each write commits, so that the replication watch knows what Litestream has yet to
   * copy (feature 8 research R7). A hook, so that the gate does not depend on storage.
   */
  setWriteListener(listener: ((now: number) => void) | undefined): void {
    this.onWrite = listener;
  }

  /** For `BACKUP_MODE=none`, where there is no lease and this instance is the only one. */
  static alwaysOpen(): WriteGate {
    return new WriteGate(() => true);
  }

  isOpen(): boolean {
    return this.mayWrite();
  }

  run<T>(write: () => T): T {
    if (!this.mayWrite()) throw new WriteNotAllowedError();
    const result = write();
    this.onWrite?.(Date.now());
    return result;
  }
}
