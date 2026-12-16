import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { displayNameMaxLength, joinPassLifetimeMs } from "@muni/shared";
import { z } from "zod";

/**
 * The join pass (feature 7b research R1, contracts/join-api.md "The join pass"): a signed cookie
 * that says who a person without an account is, from what Microsoft confirmed at sign-in. It is
 * never an account, a session or an actor. Neither the pass nor its fields are ever logged.
 */

/** The pass's fields. Short names keep the cookie small. */
export const joinPassFields = z.strictObject({
  /** The Microsoft subject: Better Auth's `account_id` for the person. */
  s: z.string().min(1),
  /** The name from the sign-in, at most 50 characters. */
  n: z.string(),
  /** The email address from the sign-in, normalised. */
  e: z.string(),
  /** The list invitation the sign-in carried, if it was usable then. */
  i: z.string().nullable(),
  /** The invitation to Muni the sign-in carried, if it was usable then. */
  m: z.string().nullable(),
  /** Whether the pass may create an account and a session (research R4). */
  o: z.boolean(),
  /** When the pass stops working, in milliseconds. */
  x: z.number().int(),
});
export type JoinPass = z.infer<typeof joinPassFields>;

/** The provider of every pass today. */
export const joinProvider = "microsoft";

/** The cookie's names: `__Secure-` over HTTPS, as the handoff cookie (research R1). */
export const joinPassCookieNames = { secure: "__Secure-muni.join", plain: "muni.join" } as const;

/** The cookie's name and attributes. `Path=/api` reaches the join routes and the accept endpoint. */
export function joinPassCookie(secure: boolean) {
  return {
    name: secure ? joinPassCookieNames.secure : joinPassCookieNames.plain,
    attributes: {
      httpOnly: true,
      secure,
      sameSite: "lax" as const,
      path: "/api",
      maxAge: joinPassLifetimeMs / 1000,
    },
  };
}

/**
 * Signs and reads passes, and makes fingerprints. Both keys are derived from `BETTER_AUTH_SECRET`
 * with HKDF-SHA256, so no new secret is needed (research R1, R5).
 */
export class JoinPasses {
  private readonly passKey: Buffer;
  private readonly fingerprintKey: Buffer;

  constructor(secret: string) {
    this.passKey = derive(secret, "muni join pass");
    this.fingerprintKey = derive(secret, "muni join fingerprint");
  }

  /** `<base64url JSON>.<base64url HMAC-SHA256>`. */
  sign(pass: JoinPass): string {
    const body = Buffer.from(JSON.stringify(pass)).toString("base64url");
    return `${body}.${this.mac(body).toString("base64url")}`;
  }

  /**
   * The pass in a cookie value, or null when it is missing, has a wrong signature or shape, or has
   * run out. The signature is checked in constant time before anything else is read.
   */
  read(value: string | undefined | null, now: number): JoinPass | null {
    if (!value) return null;
    const dot = value.lastIndexOf(".");
    if (dot <= 0) return null;
    const body = value.slice(0, dot);
    const given = Buffer.from(value.slice(dot + 1), "base64url");
    const expected = this.mac(body);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    let json: unknown;
    try {
      json = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    } catch {
      return null;
    }
    const parsed = joinPassFields.safeParse(json);
    if (!parsed.success || parsed.data.x <= now) return null;
    return parsed.data;
  }

  /**
   * The identity fingerprint (data-model.md `join_request.identity_fingerprint`): a keyed
   * HMAC-SHA256 of `provider:subject`, in hex. It means nothing outside this installation.
   */
  fingerprintOf(provider: string, subject: string): string {
    return createHmac("sha256", this.fingerprintKey).update(`${provider}:${subject}`).digest("hex");
  }

  private mac(body: string): Buffer {
    return createHmac("sha256", this.passKey).update(body).digest();
  }
}

/** The fields of a new pass, which works for 30 minutes from `now`. The name is cut to 50. */
export function passFor(
  fields: {
    subject: string;
    name: string;
    email: string;
    invitationId: string | null;
    muniInvitationId: string | null;
    own: boolean;
  },
  now: number,
): JoinPass {
  return {
    s: fields.subject,
    n: [...fields.name.trim()].slice(0, displayNameMaxLength).join("").trim(),
    e: fields.email.trim().toLowerCase(),
    i: fields.invitationId,
    m: fields.muniInvitationId,
    o: fields.own,
    x: now + joinPassLifetimeMs,
  };
}

function derive(secret: string, label: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "", label, 32));
}
