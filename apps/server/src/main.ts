import type { Server } from "node:http";
import { serve, type ServerType } from "@hono/node-server";
import { createApp } from "./app.js";
import { ConfigError, loadConfig } from "./config.js";
import { openDatabase } from "./db/client.js";
import { runMigrations } from "./db/migrate.js";
import { createStartRecords } from "./db/start-records.js";
import { WriteGate } from "./db/write-gate.js";
import { Health } from "./health.js";
import { createLogger } from "./logger.js";

/**
 * The start sequence (plan.md, Start sequence). With `BACKUP_MODE=none`: open the database,
 * migrate, write a start record, listen.
 */
async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }

  const logger = createLogger(config.logLevel);
  logger.info({ version: config.appVersion, backup: config.backup.mode }, "starting");

  const gate = WriteGate.alwaysOpen();
  const health = new Health({
    version: config.appVersion,
    writerLease: () => true,
    replicating: () => true,
    mayWrite: () => gate.isOpen(),
  });

  const database = openDatabase(config.databasePath);
  runMigrations(database.db);
  health.setRestored(database.sqlite);
  createStartRecords(database.db, gate).insert(config.appVersion, config.revision);

  const app = createApp({
    version: config.appVersion,
    health,
    logger,
    webDistPath: config.webDistPath,
  });
  const server = await listen(app.fetch, config.port);
  health.setStatus("ok");
  logger.info({ port: config.port }, "listening");

  let stopping = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, "stopping");
    health.setStatus("starting");
    server.close(() => {
      database.close();
      logger.info("stopped");
      process.exit(0);
    });
    (server as Server).closeAllConnections();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

function listen(fetch: Parameters<typeof serve>[0]["fetch"], port: number): Promise<ServerType> {
  return new Promise((resolve, reject) => {
    const server = serve({ fetch, port }, () => resolve(server));
    server.once("error", reject);
  });
}

main().catch((error: unknown) => {
  process.stderr.write(
    `Failed to start: ${error instanceof Error ? error.message : "unknown error"}\n`,
  );
  process.exit(1);
});
