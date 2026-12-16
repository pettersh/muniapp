import { describe, expect, it } from "vitest";
import {
  JoinPasses,
  joinPassCookie,
  passFor,
  type JoinPass,
} from "../../../src/access/join-pass.js";

const secret = "test".repeat(12);
const now = 1_765_800_000_000;
const passes = new JoinPasses(secret);
const pass: JoinPass = passFor(
  {
    subject: "subject-1",
    name: "Ola Nordmann",
    email: " Ola@Example.com ",
    invitationId: "inv-1",
    muniInvitationId: null,
    own: true,
  },
  now,
);

/** Changes the JSON part of a signed pass, keeping the old signature. */
function tamper(value: string, change: (fields: JoinPass) => JoinPass): string {
  const [body, mac] = value.split(".");
  const fields = JSON.parse(Buffer.from(body!, "base64url").toString()) as JoinPass;
  return `${Buffer.from(JSON.stringify(change(fields))).toString("base64url")}.${mac}`;
}

describe("the join pass (feature 7b research R1)", () => {
  it("normalises the email address and lives 30 minutes", () => {
    expect(pass.e).toBe("ola@example.com");
    expect(pass.x).toBe(now + 30 * 60 * 1000);
  });

  it("cuts the name to 50 code points", () => {
    expect([...passFor({ ...base(), name: "😀".repeat(60) }, now).n]).toHaveLength(50);
  });

  it("reads back a signed pass", () => {
    expect(passes.read(passes.sign(pass), now)).toEqual(pass);
  });

  it("reads a changed field as no pass", () => {
    const signed = passes.sign(pass);
    expect(
      passes.read(
        tamper(signed, (f) => ({ ...f, o: false })),
        now,
      ),
    ).toBeNull();
    expect(
      passes.read(
        tamper(signed, (f) => ({ ...f, s: "someone-else" })),
        now,
      ),
    ).toBeNull();
  });

  it("reads a changed signature as no pass", () => {
    const signed = passes.sign(pass);
    const last = signed.at(-1) === "A" ? "B" : "A";
    expect(passes.read(`${signed.slice(0, -1)}${last}`, now)).toBeNull();
    expect(passes.read(`${signed.split(".")[0]}.`, now)).toBeNull();
  });

  it("reads a pass past its time as no pass", () => {
    const signed = passes.sign(pass);
    expect(passes.read(signed, pass.x - 1)).toEqual(pass);
    expect(passes.read(signed, pass.x)).toBeNull();
  });

  it("reads a pass signed with another secret as no pass", () => {
    expect(new JoinPasses("other".repeat(10)).read(passes.sign(pass), now)).toBeNull();
  });

  it.each(["", "junk", ".", "a.b.c", "e30.e30"])("reads %j as no pass", (value) => {
    expect(passes.read(value, now)).toBeNull();
  });

  it("reads a well signed value of the wrong shape as no pass", () => {
    const body = Buffer.from(JSON.stringify({ s: "x" })).toString("base64url");
    const signed = passes.sign(pass);
    // Sign the wrong shape with the right key, through a pass whose JSON is replaced.
    const forged = new JoinPasses(secret).sign({ ...pass, extra: 1 } as unknown as JoinPass);
    expect(passes.read(forged, now)).toBeNull();
    expect(passes.read(`${body}.${signed.split(".")[1]}`, now)).toBeNull();
  });

  it("keeps the fingerprint stable for one subject, and different between subjects and secrets", () => {
    const a = passes.fingerprintOf("microsoft", "subject-1");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(passes.fingerprintOf("microsoft", "subject-1")).toBe(a);
    expect(passes.fingerprintOf("microsoft", "subject-2")).not.toBe(a);
    expect(new JoinPasses("other".repeat(10)).fingerprintOf("microsoft", "subject-1")).not.toBe(a);
  });

  it("names the cookie by HTTPS, with its attributes", () => {
    expect(joinPassCookie(true)).toEqual({
      name: "__Secure-muni.join",
      attributes: { httpOnly: true, secure: true, sameSite: "lax", path: "/api", maxAge: 1800 },
    });
    expect(joinPassCookie(false).name).toBe("muni.join");
  });
});

function base() {
  return {
    subject: "s",
    name: "n",
    email: "e@x.no",
    invitationId: null,
    muniInvitationId: null,
    own: false,
  };
}
