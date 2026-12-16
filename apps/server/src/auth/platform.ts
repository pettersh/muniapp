import type { DevicePlatform } from "@muni/shared";

/**
 * A coarse platform from a request's headers (feature 7 research R10). The client hint
 * `Sec-CH-UA-Platform` wins when the browser sends it; otherwise the User-Agent is read. Only the
 * result is stored: the User-Agent itself is never kept.
 */
export function platformFrom(headers: Headers | null | undefined): DevicePlatform {
  if (!headers) return "other";
  const hint = headers.get("sec-ch-ua-platform")?.replace(/"/g, "").trim().toLowerCase();
  if (hint) {
    if (hint === "android") return "android";
    if (hint === "ios") return "ios";
    if (["windows", "macos", "linux", "chrome os", "chromeos"].includes(hint)) return "desktop";
  }
  const agent = headers.get("user-agent") ?? "";
  if (/iPhone|iPad|iPod/.test(agent)) return "ios";
  if (/Android/.test(agent)) return "android";
  if (/Windows|Macintosh|X11|CrOS/.test(agent)) return "desktop";
  return "other";
}
