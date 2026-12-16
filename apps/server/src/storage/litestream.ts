import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import type { AzureBackupConfig } from "../config.js";
import type { Logger } from "../logger.js";

export const configTemplatePath = path.resolve(
  import.meta.dirname,
  "../../litestream.yml.template",
);

export interface LitestreamOptions {
  binary: string;
  databasePath: string;
  backup: AzureBackupConfig;
  logger: Logger;
  /** Where in the container the replica lives (research R19). */
  replicaPath?: string;
  /** How long to wait for the final sync on stop (research R5). */
  stopTimeoutMs?: number;
  /**
   * How long a restore may take. Litestream retries an unreachable backup for a long time, and the
   * start must fail instead (FR-015). The startup probe allows 60 s in all.
   */
  restoreTimeoutMs?: number;
  templatePath?: string;
  /** For tests that run two Litestreams at once. */
  metricsPort?: string;
}

/**
 * The port of Litestream's metrics, on 127.0.0.1 only (feature 8 research R7). A constant, not
 * configuration: nothing outside the container can reach it.
 */
export const LITESTREAM_METRICS_PORT = "9091";

export class LitestreamError extends Error {
  override name = "LitestreamError";
}

/**
 * Litestream as a child process (research R3, R5). Only the holder of the writer lease may call
 * `restore` or `startReplicating`.
 */
export class Litestream {
  private child: ChildProcess | undefined;
  private exitCallbacks: ((code: number | null) => void)[] = [];
  private stopping = false;
  private readonly configPath: string;

  constructor(private readonly options: LitestreamOptions) {
    this.configPath = writeConfig(options);
  }

  /**
   * Replaces the local database with the latest backup. With no backup yet it leaves an empty
   * database. Throws if the backup cannot be reached, including a missing container (FR-015).
   */
  async restore(): Promise<void> {
    removeLocalDatabase(this.options.databasePath);
    const timeoutMs = this.options.restoreTimeoutMs ?? 60_000;
    const { code, lastLine, timedOut } = await this.run(
      ["restore", "-if-replica-exists", "-config", this.configPath, this.options.databasePath],
      timeoutMs,
    );
    if (timedOut) {
      throw new LitestreamError(`litestream restore failed: no answer within ${timeoutMs} ms`);
    }
    if (code !== 0) {
      throw new LitestreamError(`litestream restore failed with exit code ${code}: ${lastLine}`);
    }
  }

  /** Starts `litestream replicate`. */
  startReplicating(): void {
    if (this.child) return;
    this.stopping = false;
    const child = spawn(this.options.binary, ["replicate", "-config", this.configPath], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.child = child;
    this.forwardLogs(child);
    child.on("exit", (code) => {
      this.child = undefined;
      if (!this.stopping) {
        this.options.logger.error({ code }, "litestream exited unexpectedly");
        for (const callback of this.exitCallbacks) callback(code);
      }
    });
  }

  /** Called when Litestream exits without being asked to. */
  onUnexpectedExit(callback: (code: number | null) => void): void {
    this.exitCallbacks.push(callback);
  }

  isRunning(): boolean {
    return this.child !== undefined && this.child.exitCode === null;
  }

  /** Stops Litestream, which makes a final sync first. Kills it after the timeout. */
  async stop(): Promise<void> {
    const child = this.child;
    if (!child || child.exitCode !== null) return;
    this.stopping = true;
    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    child.kill("SIGTERM");
    const timeout = setTimeout(() => {
      this.options.logger.warn("litestream did not stop in time; killing it");
      child.kill("SIGKILL");
    }, this.options.stopTimeoutMs ?? 35_000);
    await exited;
    clearTimeout(timeout);
  }

  private run(
    args: string[],
    timeoutMs: number,
  ): Promise<{ code: number | null; lastLine: string; timedOut: boolean }> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.options.binary, args, { stdio: ["ignore", "pipe", "pipe"] });
      let lastLine = "";
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeoutMs);
      this.forwardLogs(child, (line) => {
        lastLine = line.split("\n")[0] ?? "";
      });
      child.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once("close", (code) => {
        clearTimeout(timer);
        resolve({ code, lastLine, timedOut });
      });
    });
  }

  /** Litestream logs JSON lines on stderr; pass them on through our logger. */
  private forwardLogs(child: ChildProcess, onLine?: (line: string) => void): void {
    const log = this.options.logger.child({ component: "litestream" });
    for (const stream of [child.stdout, child.stderr]) {
      if (!stream) continue;
      readline.createInterface({ input: stream }).on("line", (line) => {
        if (line.trim() === "") return;
        onLine?.(line);
        try {
          const {
            level,
            msg,
            time: _time,
            ...fields
          } = JSON.parse(line) as Record<string, unknown>;
          const method = level === "ERROR" ? "error" : level === "WARN" ? "warn" : "info";
          log[method](fields, String(msg));
        } catch {
          log.info(line);
        }
      });
    }
  }
}

/** Renders the template. A line whose value is empty is left out (litestream.yml.template). */
export function renderConfig(template: string, values: Record<string, string | undefined>): string {
  return template
    .split("\n")
    .flatMap((line) => {
      let empty = false;
      const rendered = line.replace(/\$\{([A-Z_]+)\}/g, (_match, name: string) => {
        const value = values[name];
        if (value === undefined || value === "") empty = true;
        return value ?? "";
      });
      return empty ? [] : [rendered];
    })
    .join("\n");
}

function writeConfig(options: LitestreamOptions): string {
  const template = fs.readFileSync(options.templatePath ?? configTemplatePath, "utf8");
  const content = renderConfig(template, {
    DATABASE_PATH: options.databasePath,
    AZURE_STORAGE_ACCOUNT: options.backup.account,
    AZURE_STORAGE_ACCOUNT_KEY: options.backup.accountKey,
    AZURE_STORAGE_CONTAINER: options.backup.container,
    AZURE_STORAGE_ENDPOINT: options.backup.endpoint,
    REPLICA_PATH: options.replicaPath ?? "db",
    LITESTREAM_METRICS_PORT: options.metricsPort ?? LITESTREAM_METRICS_PORT,
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muni-litestream-"));
  const file = path.join(dir, "litestream.yml");
  fs.writeFileSync(file, content, { mode: 0o600 });
  return file;
}

/** The database, its sidecar files and Litestream's local state for it. */
function removeLocalDatabase(databasePath: string): void {
  const dir = path.dirname(databasePath);
  const name = path.basename(databasePath);
  fs.mkdirSync(dir, { recursive: true });
  for (const file of [name, `${name}-wal`, `${name}-shm`, `.${name}-litestream`]) {
    fs.rmSync(path.join(dir, file), { recursive: true, force: true });
  }
}
