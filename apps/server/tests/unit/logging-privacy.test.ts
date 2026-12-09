import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { Health } from "../../src/health.js";
import { createLogger } from "../../src/logger.js";
import { scrubAttributes } from "../../src/telemetry.js";

// No personal data in logs or traces (OB-02, SC-009).

const email = "kari.nordmann@example.com";
const ip = "203.0.113.42";
const token = "Bearer eyJhbGciOiJIUzI1NiJ9.secret-token";
const cookie = "session=very-secret-session";

describe("the request log", () => {
  it("contains no email address, IP address, authorization header or cookie", async () => {
    const output: string[] = [];
    const logger = createLogger("trace", { write: (line: string) => output.push(line) });
    const health = new Health({
      version: "dev",
      writerLease: () => true,
      replicating: () => true,
      mayWrite: () => true,
    });
    const app = createApp({ version: "dev", health, logger, webDistPath: "/nonexistent" });

    for (const path of [
      `/api/version?email=${encodeURIComponent(email)}`,
      `/api/unknown/${encodeURIComponent(email)}`,
      `/health?probe=live&email=${encodeURIComponent(email)}`,
    ]) {
      await app.request(path, {
        headers: {
          authorization: token,
          cookie,
          "x-forwarded-for": ip,
          "x-real-ip": ip,
          "user-agent": `Mozilla/5.0 ${email}`,
        },
      });
    }

    const log = output.join("\n");
    expect(output.length).toBe(3);
    for (const value of [email, encodeURIComponent(email), ip, "secret-token", "very-secret"]) {
      expect(log).not.toContain(value);
    }
  });

  it("redacts authorization and cookie headers if code ever logs them", () => {
    const output: string[] = [];
    const logger = createLogger("info", { write: (line: string) => output.push(line) });
    logger.info({ headers: { authorization: token, cookie, "set-cookie": cookie } }, "headers");
    expect(output.join("")).not.toContain("secret");
  });
});

describe("trace attributes", () => {
  it("lose client addresses, user agents and query strings before export", () => {
    const scrubbed = scrubAttributes({
      "http.request.method": "GET",
      "http.route": "/api/version",
      "url.full": `https://muniapp.no/api/version?email=${email}`,
      "url.path": "/api/version",
      "url.query": `email=${email}`,
      "http.target": `/api/version?email=${email}`,
      "client.address": ip,
      "network.peer.address": ip,
      "net.peer.ip": ip,
      "user_agent.original": "Mozilla/5.0",
      "http.response.status_code": 200,
    });
    expect(scrubbed).toEqual({
      "http.request.method": "GET",
      "http.route": "/api/version",
      "url.full": "https://muniapp.no/api/version",
      "url.path": "/api/version",
      "http.target": "/api/version",
      "http.response.status_code": 200,
    });
  });
});
