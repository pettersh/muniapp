// A fake of Microsoft's authorize and token endpoints, for tests and local development only
// (research R12). It is never deployed. Point the server at it with MICROSOFT_AUTHORITY.
//
//   pnpm --filter @muni/server dev:fake-microsoft    # listens on http://localhost:8090
//
// The authorize page lets you pick the email address, the name and the tenant (`tid`) to sign in
// with. The token endpoint returns an unsigned ID token with those claims: Better Auth decodes the ID
// token it gets over the back channel without checking a signature.
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { serve, type ServerType } from "@hono/node-server";
import { Hono } from "hono";

export const personalAccountTenant = "9188040d-6c67-4c5b-b112-36a304b66dad";

export interface FakeIdentity {
  email?: string;
  name?: string;
  tid?: string;
  /** Microsoft's stable ID for the person. Defaults to one derived from the email address. */
  oid?: string;
}

interface PendingCode {
  identity: FakeIdentity;
  redirectUri: string;
  codeChallenge: string | undefined;
}

export interface FakeMicrosoft {
  /** The authority to set as MICROSOFT_AUTHORITY. */
  url: string;
  close(): Promise<void>;
}

/** The `oid` the fake gives an email address when none is chosen. */
export function oidFor(email: string | undefined): string {
  return createHash("sha256")
    .update(email ?? "no-email")
    .digest("hex")
    .slice(0, 32);
}

export function createFakeMicrosoftApp(authority: () => string): Hono {
  const app = new Hono();
  const codes = new Map<string, PendingCode>();

  app.get("/:tenant/oauth2/v2.0/authorize", (c) => {
    const q = c.req.query();
    const hidden = ["redirect_uri", "state", "code_challenge", "client_id"]
      .map((name) => `<input type="hidden" name="${name}" value="${escape(q[name] ?? "")}">`)
      .join("\n");
    return c.html(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Fake Microsoft</title>
<meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="font-family: system-ui; max-width: 30rem; margin: 2rem auto; padding: 0 1rem">
<h1>Fake Microsoft</h1>
<p>For local development only. Pick who to sign in as.</p>
<form method="post">
${hidden}
<p><label>Email<br><input name="email" type="email" value="kari@example.com" required></label></p>
<p><label>Name<br><input name="name" value="Kari Nordmann"></label></p>
<p><label>Tenant (tid)<br><input name="tid" value="${personalAccountTenant}" size="40"></label></p>
<p><button type="submit">Sign in</button> <button type="submit" name="cancel" value="1">Cancel</button></p>
</form></body></html>`);
  });

  app.post("/:tenant/oauth2/v2.0/authorize", async (c) => {
    const form = await c.req.parseBody();
    const field = (name: string) => (typeof form[name] === "string" ? (form[name] as string) : "");
    const redirectUri = field("redirect_uri");
    const target = new URL(redirectUri);
    target.searchParams.set("state", field("state"));
    if (field("cancel")) {
      target.searchParams.set("error", "access_denied");
      return c.redirect(target.toString(), 302);
    }
    const code = randomUUID();
    codes.set(code, {
      identity: {
        email: field("email") || undefined,
        name: field("name") || undefined,
        tid: field("tid") || personalAccountTenant,
        oid: field("oid") || undefined,
      },
      redirectUri,
      codeChallenge: field("code_challenge") || undefined,
    });
    target.searchParams.set("code", code);
    return c.redirect(target.toString(), 302);
  });

  app.post("/:tenant/oauth2/v2.0/token", async (c) => {
    const form = await c.req.parseBody();
    const code = typeof form.code === "string" ? form.code : "";
    const pending = codes.get(code);
    codes.delete(code);
    if (!pending || pending.redirectUri !== form.redirect_uri) {
      return c.json({ error: "invalid_grant" }, 400);
    }
    if (pending.codeChallenge) {
      const verifier = typeof form.code_verifier === "string" ? form.code_verifier : "";
      const challenge = createHash("sha256").update(verifier).digest("base64url");
      if (challenge !== pending.codeChallenge) return c.json({ error: "invalid_grant" }, 400);
    }
    const { identity } = pending;
    const tid = identity.tid ?? personalAccountTenant;
    const now = Math.floor(Date.now() / 1000);
    const claims: Record<string, unknown> = {
      iss: `${authority()}/${tid}/v2.0`,
      aud: typeof form.client_id === "string" ? form.client_id : "fake-client",
      sub: randomUUID(),
      oid: identity.oid ?? oidFor(identity.email),
      tid,
      iat: now,
      nbf: now,
      exp: now + 3600,
      ...(identity.email ? { email: identity.email } : {}),
      ...(identity.name ? { name: identity.name } : {}),
    };
    return c.json({
      token_type: "Bearer",
      scope: "openid profile email",
      expires_in: 3600,
      access_token: `fake-access-${randomUUID()}`,
      id_token: unsignedJwt(claims),
    });
  });

  return app;
}

/** Starts the fake on `port` (0 picks a free one). */
export function startFakeMicrosoft({ port }: { port: number }): Promise<FakeMicrosoft> {
  let url = "";
  const app = createFakeMicrosoftApp(() => url);
  return new Promise((resolve, reject) => {
    const server: ServerType = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, (info) => {
      url = `http://127.0.0.1:${info.port}`;
      resolve({
        url,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
    server.once("error", reject);
  });
}

function unsignedJwt(claims: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "RS256", typ: "JWT", kid: "fake" })}.${part(claims)}.fake-signature`;
}

function escape(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.FAKE_MICROSOFT_PORT ?? 8090);
  const fake = await startFakeMicrosoft({ port });
  process.stdout.write(
    `Fake Microsoft on ${fake.url}. Set MICROSOFT_AUTHORITY=${fake.url} and any values for ` +
      "BETTER_AUTH_SECRET (32+ characters), MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET.\n",
  );
}
