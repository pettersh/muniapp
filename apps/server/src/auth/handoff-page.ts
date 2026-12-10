import { createHash } from "node:crypto";
import { translate, type Language } from "@muni/shared";

const closeScript = "window.close()";

/**
 * The page's Content-Security-Policy: no scripts except the Close button's handler, no requests,
 * and the inline styles.
 */
export const handoffPageCsp = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  `script-src 'unsafe-hashes' 'sha256-${createHash("sha256").update(closeScript).digest("base64")}'`,
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

/**
 * The page Microsoft's callback ends on when it lands in another cookie store, as in the iPhone
 * Safari sheet (research R3, contracts/http-api.md "The sign-in handoff"). It shows the 6-digit code
 * to type into the app. Server-rendered, with inline CSS and no script except the Close button.
 */
export function renderHandoffPage(language: Language, code: string): string {
  const t = (key: Parameters<typeof translate>[1], values?: Record<string, string>) =>
    escapeHtml(translate(language, key, values));
  const grouped = `${code.slice(0, 3)} ${code.slice(3)}`;
  const spelled = [...code].join(" ");

  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="referrer" content="no-referrer">
<title>${t("handoffPage.title")}</title>
<style>
:root { color-scheme: light dark; --bg: #ffffff; --text: #1b1f24; --muted: #57606a; --accent: #0b5cad; --on-accent: #ffffff; --warn-bg: #fff4e5; --warn-text: #5c3700; }
@media (prefers-color-scheme: dark) {
  :root { --bg: #121417; --text: #e8eaed; --muted: #a8b0b9; --accent: #7fb6f0; --on-accent: #121417; --warn-bg: #2e2312; --warn-text: #ffd89b; }
}
body { margin: 0; background: var(--bg); color: var(--text); font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; line-height: 1.5; }
main { max-width: 32rem; margin: 0 auto; padding: 2rem 1.25rem; display: flex; flex-direction: column; gap: 1rem; }
h1 { margin: 0; font-size: 1.5rem; line-height: 1.3; }
p { margin: 0; }
.code { font-size: 2.5rem; font-weight: 700; letter-spacing: 0.1em; font-variant-numeric: tabular-nums; color: var(--text); }
.warning { padding: 0.75rem 1rem; border-radius: 0.5rem; background: var(--warn-bg); color: var(--warn-text); }
button { align-self: flex-start; font: inherit; font-weight: 600; padding: 0.75rem 1.5rem; min-height: 2.75rem; border: none; border-radius: 0.5rem; background: var(--accent); color: var(--on-accent); cursor: pointer; }
.visually-hidden { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
button:focus-visible { outline: 3px solid var(--text); outline-offset: 2px; }
</style>
</head>
<body>
<main>
<h1>${t("handoffPage.heading")}</h1>
<p class="code"><span aria-hidden="true">${escapeHtml(grouped)}</span><span class="visually-hidden">${t("handoffPage.codeLabel", { digits: spelled })}</span></p>
<p>${t("handoffPage.instruction")}</p>
<p class="warning">${t("handoffPage.warning")}</p>
<button type="button" onclick="${closeScript}">${t("handoffPage.close")}</button>
</main>
</body>
</html>
`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
