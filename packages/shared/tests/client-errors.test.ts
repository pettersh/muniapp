import { describe, expect, it } from "vitest";
import {
  clientErrorBatch,
  clientErrorReport,
  errorKind,
  routeOf,
  scrubErrorMessage,
} from "../src/index.js";

const id = "1b0c3a4e-5f60-4718-8a9b-0c1d2e3f4a5b";

const report = {
  source: "error",
  kind: "TypeError",
  message: "Cannot read properties of undefined (reading ‹text›)",
  frame: "index-abc123.js:10:20",
  route: "/lists/:id",
  platform: "android",
  installed: false,
  firstAt: 1765800000000,
  lastAt: 1765800005000,
  count: 3,
} as const;

describe("scrubErrorMessage (contracts/error-reports.md)", () => {
  it("removes text in single, double and back quotes", () => {
    const secret = "Buy milk for Kari";
    for (const quoted of [`'${secret}'`, `"${secret}"`, `\`${secret}\``]) {
      const out = scrubErrorMessage(`Cannot read properties of undefined (reading ${quoted})`);
      expect(out).toBe("Cannot read properties of undefined (reading ‹text›)");
      expect(out).not.toContain("milk");
    }
  });

  it("removes task titles and list names that come as values, in quotes", () => {
    const out = scrubErrorMessage(`Unexpected title "Dentist Tuesday" in list 'Family'`);
    expect(out).not.toContain("Dentist");
    expect(out).not.toContain("Family");
  });

  it("removes an unclosed quote and what follows it", () => {
    expect(scrubErrorMessage(`bad value "Secret plans`)).not.toContain("Secret");
  });

  it("removes email addresses and URLs", () => {
    const out = scrubErrorMessage(
      "Failed for ola.nordmann@example.com at https://muni.example/lists/abc?token=xyz",
    );
    expect(out).not.toContain("ola");
    expect(out).not.toContain("example");
    expect(out).toContain("‹email›");
    expect(out).toContain("‹url›");
  });

  it("removes UUIDs and long digit runs, and keeps short numbers", () => {
    const out = scrubErrorMessage(`No list ${id} for 4712345678, line 42`);
    expect(out).toBe("No list ‹id› for ‹n›, line 42");
  });

  it("cuts the message to 200 characters", () => {
    expect(scrubErrorMessage("word ".repeat(100))).toHaveLength(200);
  });

  it("keeps a message with nothing to remove", () => {
    expect(scrubErrorMessage("Network request failed")).toBe("Network request failed");
  });
});

describe("scrubErrorMessage and tokens", () => {
  it("removes long bare tokens", () => {
    expect(scrubErrorMessage("bearer abcdEFGH1234abcdEFGH1234abcdEFGH1234 end")).toBe(
      "bearer ‹id› end",
    );
  });
});

describe("routeOf", () => {
  it("turns UUID segments into :id", () => {
    expect(routeOf(`/lists/${id}/tasks/${id}`)).toBe("/lists/:id/tasks/:id");
  });

  it("drops the query and the fragment", () => {
    expect(routeOf(`/lists/${id}?token=secret#top`)).toBe("/lists/:id");
  });

  it("keeps the other segments and cuts to 100 characters", () => {
    expect(routeOf("/settings")).toBe("/settings");
    expect(routeOf("/" + "a".repeat(300))).toHaveLength(100);
  });
});

describe("errorKind", () => {
  it("keeps a plain name and turns anything else into Error", () => {
    expect(errorKind("TypeError")).toBe("TypeError");
    expect(errorKind("My Task Title")).toBe("Error");
    expect(errorKind(undefined)).toBe("Error");
    expect(errorKind("")).toBe("Error");
  });
});

describe("clientErrorReport and the batch", () => {
  it("accepts a valid report and a batch of 1 to 10", () => {
    expect(clientErrorReport.safeParse(report).success).toBe(true);
    expect(clientErrorBatch.safeParse({ reports: [report] }).success).toBe(true);
    expect(clientErrorBatch.safeParse({ reports: Array(10).fill(report) }).success).toBe(true);
  });

  it("refuses an empty batch and one over 10", () => {
    expect(clientErrorBatch.safeParse({ reports: [] }).success).toBe(false);
    expect(clientErrorBatch.safeParse({ reports: Array(11).fill(report) }).success).toBe(false);
  });

  it("checks every field", () => {
    const bad = (changes: object) => clientErrorReport.safeParse({ ...report, ...changes }).success;
    expect(bad({ source: "console" })).toBe(false);
    expect(bad({ kind: "Type Error" })).toBe(false);
    expect(bad({ kind: "" })).toBe(false);
    expect(bad({ message: "x".repeat(201) })).toBe(false);
    expect(bad({ frame: "x".repeat(201) })).toBe(false);
    expect(bad({ route: "" })).toBe(false);
    expect(bad({ route: "x".repeat(101) })).toBe(false);
    expect(bad({ platform: "windows" })).toBe(false);
    expect(bad({ installed: "yes" })).toBe(false);
    expect(bad({ count: 0 })).toBe(false);
    expect(bad({ count: 10_001 })).toBe(false);
    expect(bad({ count: 1.5 })).toBe(false);
  });

  it("refuses extra fields", () => {
    expect(clientErrorReport.safeParse({ ...report, stack: "…" }).success).toBe(false);
    expect(clientErrorBatch.safeParse({ reports: [report], userId: id }).success).toBe(false);
  });
});
