import { describe, expect, it } from "vitest";
import { createTestApp, useFakeMicrosoft } from "../support/fake-microsoft.js";

const fake = useFakeMicrosoft();

/**
 * FR-033, SC-008: the logs carry IDs and reason codes, never email addresses, names, session tokens,
 * the handoff secret or the code. The log is captured through sign-ins, a rejected sign-in, the
 * handoff with a code, a profile change and sign-outs.
 */
describe("no personal data in the logs", () => {
  it("logs no email, name, token, handoff secret or code", async () => {
    const t = createTestApp(fake());
    const secrets = new Set<string>([
      "kari@example.com",
      "Kari Nordmann",
      "Nordmann",
      "ola@example.com",
      "Ola Stranger",
      "Kari Changed",
      "admin@example.com",
    ]);

    // A sign-in in the same browser, and a profile change.
    const laptop = t.browser();
    await laptop.signIn({ email: "kari@example.com", name: "Kari Nordmann" });
    secrets.add(laptop.sessionToken()!);
    await laptop.request("/api/me", { method: "PATCH", json: { displayName: "Kari Changed" } });

    // A rejected sign-in.
    await t.browser().signIn({ email: "ola@example.com", name: "Ola Stranger" });

    // The handoff with a code, through another cookie store.
    const app = t.browser();
    const sheet = t.browser();
    const { microsoftUrl } = await app.startSignIn("/settings");
    secrets.add(app.cookies.get("muni.handoff")!.value.split(".")[1]!);
    const callback = await app.approveAtMicrosoft(microsoftUrl, {
      email: "admin@example.com",
      name: "Kari Nordmann",
    });
    const page = await sheet.follow(callback);
    const code = (await page.response.text()).match(/>(\d{3}) (\d{3})</)!;
    secrets.add(`${code[1]}${code[2]}`);
    secrets.add(`${code[1]} ${code[2]}`);
    await app.request("/api/auth/handoff/redeem", { method: "POST", json: { code: "000000" } });
    await app.request("/api/auth/handoff/redeem", {
      method: "POST",
      json: { code: `${code[1]}${code[2]}` },
    });
    secrets.add(app.sessionToken()!);

    // Sign-outs.
    await app.request("/api/auth/sign-out", { method: "POST", json: {} });
    await laptop.request("/api/auth/revoke-sessions", { method: "POST", json: {} });

    const log = t.logLines.join("");
    expect(t.logLines.length).toBeGreaterThan(10);
    for (const secret of secrets) {
      expect(log, `the log contains ${secret}`).not.toContain(secret);
    }
    expect(log).not.toMatch(/@example\.com/i);
    expect(log).toContain('"reason":"not_invited"');
  });
});
