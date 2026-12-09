export class WriteNotAllowedError extends Error {
  override name = "WriteNotAllowedError";
  constructor() {
    super("This instance does not hold the writer lease and may not write to the database");
  }
}

/**
 * The single path for all database writes (ADR-020). Only the instance that holds the writer
 * lease may write. Every write in the server goes through `run`.
 */
export class WriteGate {
  constructor(private readonly mayWrite: () => boolean) {}

  /** For `BACKUP_MODE=none`, where there is no lease and this instance is the only one. */
  static alwaysOpen(): WriteGate {
    return new WriteGate(() => true);
  }

  isOpen(): boolean {
    return this.mayWrite();
  }

  run<T>(write: () => T): T {
    if (!this.mayWrite()) throw new WriteNotAllowedError();
    return write();
  }
}
