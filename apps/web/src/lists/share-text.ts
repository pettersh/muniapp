/**
 * Sharing a list as text (UX-06, FR-025, research R17): the name, a blank line, and one incomplete
 * task per line in the order shown. Works offline: nothing is sent to the server.
 */
export function shareText(name: string, titles: readonly string[]): string {
  return [name, "", ...titles].join("\n");
}

export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

/** The device's share menu where there is one, otherwise the clipboard. */
export async function shareList(name: string, titles: readonly string[]): Promise<ShareOutcome> {
  const text = shareText(name, titles);
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ text });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
      // Fall back to the clipboard below.
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}
