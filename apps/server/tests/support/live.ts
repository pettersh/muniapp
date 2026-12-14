import type { Browser } from "./fake-microsoft.js";

export interface LiveEvent {
  event: string;
  data: string;
}

/**
 * Opens `GET /api/live` as the browser, and reads Server-Sent Events from it. `next()` waits for
 * the next event (or comment, when `comments` is set), `close()` ends the stream as a browser that
 * goes away does.
 */
export async function openLive(browser: Browser) {
  const response = await browser.request("/api/live");
  if (response.status !== 200 || !response.body) {
    return {
      response,
      next: async () => null,
      close: async () => undefined,
      raw: () => "",
      ended: () => true,
    };
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let all = "";
  let ended = false;
  const blocks: string[] = [];

  const fill = async (timeoutMs: number): Promise<boolean> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    const chunk = await Promise.race([reader.read(), timeout]);
    clearTimeout(timer);
    if (chunk?.done) ended = true;
    if (!chunk || chunk.done) return false;
    const text = decoder.decode(chunk.value, { stream: true });
    buffer += text;
    all += text;
    let index;
    while ((index = buffer.indexOf("\n\n")) >= 0) {
      blocks.push(buffer.slice(0, index));
      buffer = buffer.slice(index + 2);
    }
    return true;
  };

  /** The next block: an event, a `retry:` line or a comment. Null when nothing comes in time. */
  const nextBlock = async (timeoutMs: number): Promise<string | null> => {
    const end = Date.now() + timeoutMs;
    while (blocks.length === 0) {
      const left = end - Date.now();
      if (left <= 0 || !(await fill(left))) return blocks.shift() ?? null;
    }
    return blocks.shift() ?? null;
  };

  return {
    response,
    /** The next event, skipping `retry:` and comment lines unless `comments` is set. */
    async next(timeoutMs = 1000, comments = false): Promise<LiveEvent | null> {
      const end = Date.now() + timeoutMs;
      for (;;) {
        const block = await nextBlock(Math.max(0, end - Date.now()));
        if (block === null) return null;
        if (block.startsWith(":")) {
          if (comments) return { event: "comment", data: block.slice(1).trim() };
          continue;
        }
        if (block.startsWith("retry:")) {
          if (comments) return { event: "retry", data: block.slice(6).trim() };
          continue;
        }
        const event = /^event: (.*)$/m.exec(block)?.[1] ?? "message";
        const data = /^data: (.*)$/m.exec(block)?.[1] ?? "";
        return { event, data };
      }
    },
    async close() {
      await reader.cancel().catch(() => undefined);
    },
    raw: () => all,
    /** Whether the server ended the stream. */
    ended: () => ended,
  };
}
