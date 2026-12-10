import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { healthResponse, type HealthResponse } from "@muni/shared";
import Database from "better-sqlite3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AzureBackupConfig } from "../../src/config.js";
import { startAzurite, type Azurite } from "./setup/azurite.js";

// quickstart.md Q4: two instances of the built server against Azurite, the second started while the
// first runs, as during a deployment on Container Apps (research R1).

const serverRoot = path.resolve(import.meta.dirname, "../..");
const mainJs = path.join(serverRoot, "dist/main.js");

interface LogLine {
  time: string;
  msg: string;
  [key: string]: unknown;
}

interface Instance {
  version: string;
  port: number;
  databasePath: string;
  logs: LogLine[];
  child: ChildProcess;
  exited: Promise<number | null>;
  health(): Promise<{ code: number; body: HealthResponse } | undefined>;
  logTime(msg: string): number;
}

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = net.createServer().listen(0, () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

async function startInstance(
  backup: AzureBackupConfig,
  version: string,
  revision?: string,
): Promise<Instance> {
  const port = await freePort();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muni-handover-"));
  const databasePath = path.join(dir, "muni.db");
  const child = spawn(process.execPath, [mainJs], {
    cwd: serverRoot,
    env: {
      PATH: process.env.PATH,
      PORT: String(port),
      APP_VERSION: version,
      DATABASE_PATH: databasePath,
      BACKUP_MODE: "azure",
      AZURE_STORAGE_ACCOUNT: backup.account,
      AZURE_STORAGE_CONTAINER: backup.container,
      AZURE_STORAGE_ENDPOINT: backup.endpoint,
      AZURE_STORAGE_ACCOUNT_KEY: backup.accountKey,
      LOG_LEVEL: "info",
      ...(revision ? { CONTAINER_APP_REVISION: revision } : {}),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const logs: LogLine[] = [];
  readline.createInterface({ input: child.stdout! }).on("line", (line) => {
    try {
      logs.push(JSON.parse(line) as LogLine);
    } catch {
      logs.push({ time: new Date().toISOString(), msg: line });
    }
  });
  readline.createInterface({ input: child.stderr! }).on("line", (line) => {
    logs.push({ time: new Date().toISOString(), msg: line });
  });
  const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
  return {
    version,
    port,
    databasePath,
    logs,
    child,
    exited,
    health: async () => {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        return { code: res.status, body: healthResponse.parse(await res.json()) };
      } catch {
        return undefined;
      }
    },
    logTime: (msg) => {
      const line = logs.find((l) => l.msg === msg);
      if (!line) throw new Error(`${version} never logged "${msg}"`);
      return Date.parse(line.time);
    },
  };
}

async function waitForHealthy(instance: Instance, timeoutMs = 90_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await instance.health())?.code === 200) return;
    if (instance.child.exitCode !== null) break;
    await sleep(100);
  }
  throw new Error(
    `${instance.version} did not become healthy:\n${instance.logs.map((l) => l.msg).join("\n")}`,
  );
}

function startRecords(databasePath: string): string[] {
  const db = new Database(databasePath, { readonly: true, fileMustExist: true });
  const rows = db.prepare("SELECT app_version FROM start_records ORDER BY started_at").all() as {
    app_version: string;
  }[];
  db.close();
  return rows.map((r) => r.app_version);
}

async function stop(instance: Instance): Promise<number | null> {
  if (instance.child.exitCode === null) instance.child.kill("SIGTERM");
  return instance.exited;
}

describe("handover between two instances (ADR-022, quickstart Q4)", () => {
  let azurite: Azurite;
  const instances: Instance[] = [];

  beforeAll(async () => {
    if (!fs.existsSync(mainJs)) throw new Error("Build the server first: pnpm build");
    azurite = await startAzurite();
  });

  afterAll(async () => {
    for (const instance of instances) {
      if (instance.child.exitCode === null) instance.child.kill("SIGKILL");
    }
    await azurite?.stop();
  });

  it("hands over without two writers and keeps every start record", async () => {
    const backup = await azurite.createContainer();

    const first = await startInstance(backup, "v1");
    instances.push(first);
    await waitForHealthy(first);

    // Watch both instances while the second one starts.
    let bothHeldLease = false;
    let firstDrained = false;
    let watching = true;
    const second = await startInstance(backup, "v2");
    instances.push(second);
    const watcher = (async () => {
      while (watching) {
        const [a, b] = await Promise.all([first.health(), second.health()]);
        if (a?.body.checks.writerLease && b?.body.checks.writerLease) bothHeldLease = true;
        if (a?.body.status === "drained") firstDrained = true;
        await sleep(50);
      }
    })();

    await waitForHealthy(second);
    watching = false;
    await watcher;

    // The first reported drained, and finished handing over before the second restored.
    expect(firstDrained).toBe(true);
    const drained = first.logTime("drained: stopped writing and handed over");
    const restoring = second.logTime("restoring the database");
    expect(drained).toBeLessThanOrEqual(restoring);
    expect(bothHeldLease).toBe(false);

    const firstHealth = await first.health();
    expect(firstHealth?.code).toBe(503);
    expect(firstHealth?.body).toMatchObject({
      status: "drained",
      checks: { writerLease: false, replicating: false, writable: false },
    });

    // The second has every start record the first wrote, and its own.
    expect(startRecords(second.databasePath)).toEqual(["v1", "v2"]);

    // The platform then stops the old one; a later normal restart keeps everything.
    expect(await stop(first)).toBe(0);
    expect(await stop(second)).toBe(0);
    const third = await startInstance(backup, "v3");
    instances.push(third);
    await waitForHealthy(third);
    expect(startRecords(third.databasePath)).toEqual(["v1", "v2", "v3"]);
    expect(await stop(third)).toBe(0);
  });

  it("keeps a new revision writing when the platform starts the old revision again", async () => {
    // The outage in research R23: the old revision started again during a deployment and took
    // the lease from the new one.
    const backup = await azurite.createContainer();
    const old = await startInstance(backup, "v1", "ca-muni-prod--r1");
    instances.push(old);
    await waitForHealthy(old);
    const current = await startInstance(backup, "v2", "ca-muni-prod--r2");
    instances.push(current);
    await waitForHealthy(current);
    expect(await stop(old)).toBe(0);

    const restarted = await startInstance(backup, "v1", "ca-muni-prod--r1");
    instances.push(restarted);
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      expect((await current.health())?.code).toBe(200);
      await sleep(250);
    }
    expect(
      restarted.logs.some((l) => l.msg.startsWith("a newer revision holds the writer lease")),
    ).toBe(true);
    expect(restarted.logs.some((l) => l.msg === "listening")).toBe(false);

    // When the new revision stops, the old one takes the free lease and keeps every record.
    expect(await stop(current)).toBe(0);
    await waitForHealthy(restarted);
    expect(startRecords(restarted.databasePath)).toEqual(["v1", "v2", "v1"]);
    expect(await stop(restarted)).toBe(0);
  });

  it("does not start when the backup container is missing (FR-015)", async () => {
    const instance = await startInstance(azurite.missingContainer(), "v1");
    instances.push(instance);
    expect(await instance.exited).not.toBe(0);
    expect(instance.logs.some((l) => l.msg === "listening")).toBe(false);
  });
});
