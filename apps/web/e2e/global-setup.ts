// Puts the end-to-end users on the allowlist before the tests run, as the administrator does on
// the admin page (feature 4, ADR-024). The server's database is new on every run.
import { chromium, type FullConfig } from "@playwright/test";
import { admin, signIn, users } from "./support";

export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]!.use.baseURL!;
  const browser = await chromium.launch();
  const page = await browser.newPage({ baseURL, locale: "en-GB" });
  await signIn(page, admin);
  for (const user of Object.values(users)) {
    const status = await page.evaluate(async (email) => {
      const res = await fetch("/api/admin/allowlist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });
      return res.status;
    }, user.email);
    // 409: the server was reused, and the address is listed already.
    if (status !== 201 && status !== 409) throw new Error(`allowlist answered ${status}`);
  }
  await browser.close();
}
