import { createECDH, randomBytes, type ECDH } from "node:crypto";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { decrypt } from "http_ece";

/**
 * A local push service for the tests (feature 6 research R17). It answers like a real one, chosen
 * by the first part of the endpoint's path (`/201/...`, `/404/...`, `/410/...`, `/413/...`,
 * `/429/...`, `/500/...`, `/slow/...`), and records each request's headers and body.
 */

export interface RecordedPush {
  path: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

export type FakeAnswer = "201" | "404" | "410" | "413" | "429" | "500" | "slow";

export interface FakePushService {
  url: string;
  requests: RecordedPush[];
  /** The most requests the service had open at the same time. */
  maxInFlight(): number;
  /** An endpoint that answers as `answer`, unique per call. */
  endpoint(answer?: FakeAnswer): string;
  close(): Promise<void>;
}

export async function startFakePushService(options: { delayMs?: number } = {}) {
  const requests: RecordedPush[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let counter = 0;
  const server: Server = createServer((req, res) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const path = req.url ?? "/";
      requests.push({ path, headers: req.headers, body: Buffer.concat(chunks) });
      const answer = path.split("/")[1] ?? "201";
      const finish = () => {
        inFlight--;
        if (answer === "slow") return; // Never answers: the sender's timeout ends it.
        res.statusCode = Number(answer) || 201;
        res.end();
      };
      setTimeout(finish, options.delayMs ?? 0);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${port}`;
  const service: FakePushService = {
    url,
    requests,
    maxInFlight: () => maxInFlight,
    endpoint: (answer = "201") => `${url}/${answer}/device-${++counter}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
  return service;
}

/** A device's push keys, as a browser makes them: a P-256 key pair and a 16-byte secret. */
export interface DeviceKeys {
  ecdh: ECDH;
  p256dh: string;
  auth: string;
}

export function deviceKeys(): DeviceKeys {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    ecdh,
    p256dh: ecdh.getPublicKey().toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
  };
}

/** Decrypts a recorded body with the device's keys (RFC 8291, `aes128gcm`). */
export function decryptFor(keys: DeviceKeys, body: Buffer): string {
  return decrypt(body, {
    version: "aes128gcm",
    privateKey: keys.ecdh,
    authSecret: keys.auth,
  }).toString("utf8");
}
