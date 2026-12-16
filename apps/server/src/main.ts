// The server's entry point: the configuration, the database with its backup, the writer lease, and the
// HTTP server. Started with `--import ./dist/telemetry.js`, so that telemetry is set up first.
import type { Server } from "node:http";
import { serve, type ServerType } from "@hono/node-server";
import { liveLookup } from "./access/membership.js";
import type { AlertTargets } from "./admin/alert-test.js";
import { createApp } from "./app.js";
import { AccessRules } from "./auth/access-rules.js";
import { AllowlistStore } from "./auth/allowlist-store.js";
import { createAuth } from "./auth/auth.js";
import { removeExpiredHandoffs } from "./auth/handoff-plugin.js";
import { ConfigError, loadConfig, type Config } from "./config.js";
import { openDatabase, type DatabaseHandle } from "./db/client.js";
import { runMigrations } from "./db/migrate.js";
import { createStartRecords } from "./db/start-records.js";
import { WriteGate } from "./db/write-gate.js";
import { HealthCounters } from "./health/counters.js";
import { Health } from "./health.js";
import { LiveHub } from "./live/hub.js";
import { runSweep } from "./join/sweep.js";
import { PushSender } from "./push/send.js";
import { CostReader } from "./health/cost-reader.js";
import { databaseSize } from "./health/figures.js";
import { ReminderSender } from "./reminders/sender.js";
import { createLogger, type Logger } from "./logger.js";
import { createContainerClient } from "./storage/blob.js";
import { Litestream } from "./storage/litestream.js";
import { ReplicationWatch, whenChanged } from "./storage/replication-watch.js";
import { WriterLease } from "./storage/writer-lease.js";
import { removeOldOutcomes } from "./sync/applied-changes.js";
import { shutdownTelemetry } from "./telemetry.js";
import { instruments, registerGauges } from "./telemetry/metrics.js";

/** What differs between `BACKUP_MODE=azure` and `none`. */
interface Backup {
  gate: WriteGate;
  writerLease(): boolean;
  replicating(): boolean;
  othersHoldLease?(): boolean;
  /** Takes the writer lease and restores the database. */
  prepare(): Promise<void>;
  startReplicating(): void;
  /** Stops Litestream and gives up the lease. */
  shutdown(): Promise<void>;
}

/**
 * The start sequence (plan.md, Start sequence): acquire the writer lease, restore, migrate,
 * replicate, write a start record, listen. Any failure before listening exits non-zero (FR-015).
 */
async function main(): Promise<void> {
  // When main() began, for the start duration measurement (feature 8 research R11).
  const began = Date.now();
  const config = loadConfigOrExit();
  const logger = createLogger(config.logLevel);
  logger.info(
    { version: config.appVersion, revision: config.revision, backup: config.backup.mode },
    "starting",
  );

  // The checks call `backup` only after it is created below.
  const health: Health = new Health({
    version: config.appVersion,
    writerLease: () => backup.writerLease(),
    replicating: () => backup.replicating(),
    mayWrite: () => backup.gate.isOpen(),
    othersHoldLease: () => backup.othersHoldLease?.() ?? true,
  });
  // The live streams (feature 4 contracts/live-updates.md). Created once the database is open; an
  // instance that loses the writer lease, or stops, closes them so the apps reconnect elsewhere.
  let liveHub: LiveHub | undefined;
  const backup: Backup =
    config.backup.mode === "azure"
      ? azureBackup(config, logger, health, () => liveHub?.closeAll())
      : noBackup();

  let database: DatabaseHandle | undefined;
  let server: ServerType | undefined;
  let reminders: ReminderSender | undefined;
  let stopping = false;
  // The error counters of the health section, from the start of this instance (feature 8).
  const counters = new HealthCounters(began);
  // How far behind the backup is: only with a backup to watch (research R7).
  const costReader = new CostReader({
    budgetId: config.costBudgetId,
    clientId: config.backup.mode === "azure" ? config.backup.clientId : undefined,
    logger,
  });
  const watch = config.backup.mode === "azure" ? new ReplicationWatch() : undefined;
  registerGauges({
    liveConnections: () => liveHub?.count() ?? 0,
    backupLag: () => watch?.lagSeconds() ?? null,
  });

  const shutdown = async (reason: string, code: number) => {
    if (stopping) return;
    stopping = true;
    logger.info({ reason }, "stopping");
    if (health.getStatus() === "ok") health.setStatus("starting");
    liveHub?.closeAll();
    await reminders?.stop();
    watch?.stop();
    costReader.stop();
    if (server) {
      const closed = new Promise<void>((resolve) => server?.close(() => resolve()));
      (server as Server).closeAllConnections();
      await closed;
    }
    await backup.shutdown().catch((error: unknown) => {
      logger.error({ err: errorName(error) }, "backup shutdown failed");
    });
    database?.close();
    logger.info("stopped");
    await shutdownTelemetry();
    process.exit(code);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM", 0));
  process.on("SIGINT", () => void shutdown("SIGINT", 0));

  try {
    await backup.prepare();
    database = openDatabase(config.databasePath);
    runMigrations(database.db);
    if (watch) {
      // Only a write that changed a row is pending for Litestream (see `whenChanged`).
      const changes = database.sqlite.prepare("SELECT total_changes()").pluck();
      backup.gate.setWriteListener(
        whenChanged(
          () => changes.get() as number,
          (now) => watch.wrote(now),
        ),
      );
    }
    health.setRestored(database.sqlite);
    backup.startReplicating();
    watch?.start();
    createStartRecords(database.db, backup.gate).insert(config.appVersion, config.revision);
    removeExpiredHandoffs(database.db, backup.gate);
    // The record of applied changes is kept 30 days (feature 3 research R3). Only the instance
    // that holds the writer lease removes rows; elsewhere the gate is closed and nothing happens.
    const db = database.db;
    const removeOld = () => {
      try {
        removeOldOutcomes(db, backup.gate);
      } catch (error) {
        logger.error({ err: errorName(error) }, "could not remove old applied changes");
      }
    };
    removeOld();
    setInterval(removeOld, 24 * 60 * 60 * 1000).unref();

    // Sign-in (research R11): name what is missing, never a value.
    const rules = new AccessRules({
      adminEmail: config.access.adminEmail,
      allowlist: new AllowlistStore(database.db, backup.gate),
    });
    if (config.signIn.mode === "not_configured") {
      logger.warn({ missing: config.signIn.missing }, "sign-in is turned off: variables missing");
    }
    const auth = createAuth({ config, db: database.db, gate: backup.gate, logger, rules });
    liveHub = new LiveHub(liveLookup(database.db));
    // Web push (feature 6): one sender, and one pool, for reminders and list notifications.
    if (config.push.mode === "not_configured") {
      logger.warn("push is turned off: VAPID keys missing");
    }
    const push = new PushSender(config.push, { counters });
    const alertTargets: AlertTargets = { watch, counters };
    costReader.start();

    const app = createApp({
      version: config.appVersion,
      health,
      logger,
      webDistPath: config.webDistPath,
      auth,
      rules,
      appUrl: config.appUrl,
      db: database.db,
      gate: backup.gate,
      liveHub,
      push,
      counters,
      alertTargets,
      healthSources: {
        startedAt: began,
        databaseBytes: () => databaseSize(database!.sqlite, config.databasePath),
        watch,
        liveConnections: () => liveHub?.count() ?? 0,
        cost: () => costReader.current(),
      },
    });
    server = await listen(app.fetch, config.port);
    instruments().startDuration.record(Date.now() - began);
    // The reminder sender (ADR-026): a timer that runs only while this instance holds the lease.
    reminders = new ReminderSender({ db, gate: backup.gate, push, hub: liveHub, logger });
    reminders.start();
    alertTargets.reminders = reminders;
    // The sweep of requests to join (feature 7b research R8): at start and every hour, only while
    // this instance holds the lease. Notices go through the same push pool as reminders.
    const sweep = () => runSweep({ db, gate: backup.gate, push, logger, rules }, logger);
    void sweep();
    setInterval(() => void sweep(), 60 * 60 * 1000).unref();
  } catch (error) {
    logger.error({ err: errorName(error), message: errorMessage(error) }, "failed to start");
    await shutdown("failed to start", 1);
    return;
  }

  if (health.getStatus() === "starting") health.setStatus("ok");
  logger.info({ port: config.port }, "listening");
}

function noBackup(): Backup {
  return {
    gate: WriteGate.alwaysOpen(),
    writerLease: () => true,
    replicating: () => true,
    prepare: async () => undefined,
    startReplicating: () => undefined,
    shutdown: async () => undefined,
  };
}

function azureBackup(
  config: Config,
  logger: Logger,
  health: Health,
  onDrained: () => void,
): Backup {
  if (config.backup.mode !== "azure") throw new Error("BACKUP_MODE is not azure");
  const lease = new WriterLease({
    container: createContainerClient(config.backup),
    holderVersion: config.appVersion,
    revision: config.revision,
    logger,
  });
  const litestream = new Litestream({
    binary: config.litestreamPath,
    databasePath: config.databasePath,
    backup: config.backup,
    logger,
  });
  let drained = false;

  // Drained mode (plan.md): stop writes, stop Litestream after its final sync, report the release.
  lease.onLost(() => {
    drained = true;
    health.setStatus("drained");
    // A drained instance stops writing, so it would stop sending events too (research R3).
    onDrained();
    void (async () => {
      await litestream.stop();
      await lease.markReleased();
      logger.info("drained: stopped writing and handed over");
    })().catch((error: unknown) => {
      logger.error({ err: errorName(error) }, "could not complete the handover");
    });
  });

  litestream.onUnexpectedExit(() => {
    // Without replication, writes would not be backed up. Restart cleanly.
    process.kill(process.pid, "SIGTERM");
  });

  return {
    gate: new WriteGate(() => lease.isHeld() && !drained),
    writerLease: () => lease.isHeld(),
    replicating: () => litestream.isRunning(),
    othersHoldLease: () => lease.othersHoldLease(),
    prepare: async () => {
      logger.info({ holder: lease.holderId }, "acquiring the writer lease");
      await lease.acquire();
      logger.info("restoring the database");
      await litestream.restore();
    },
    startReplicating: () => litestream.startReplicating(),
    shutdown: async () => {
      await litestream.stop();
      await lease.release();
      lease.stop();
    },
  };
}

function loadConfigOrExit(): Config {
  try {
    return loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }
}

function listen(fetch: Parameters<typeof serve>[0]["fetch"], port: number): Promise<ServerType> {
  return new Promise((resolve, reject) => {
    const server = serve({ fetch, port }, () => resolve(server));
    server.once("error", reject);
  });
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

/** The first line only: Azure SDK errors carry the full response below it. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? (error.message.split("\n")[0] ?? "") : "unknown error";
}

main().catch((error: unknown) => {
  process.stderr.write(`Failed to start: ${errorMessage(error)}\n`);
  process.exit(1);
});
