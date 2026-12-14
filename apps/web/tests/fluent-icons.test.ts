// @vitest-environment node
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { iconModulePath, renderIconModule } from "../scripts/icons";

// The icon module is generated and committed (feature 3b research R1). Regenerating it must change
// nothing: run `pnpm --filter @muni/web icons` after changing the list of icons.
describe("fluent-icons.ts", () => {
  it("matches what scripts/icons.ts generates", () => {
    expect(fs.readFileSync(iconModulePath, "utf8")).toBe(renderIconModule());
  });

  it("carries Microsoft's MIT notice", () => {
    const text = fs.readFileSync(iconModulePath, "utf8");
    expect(text).toContain("Copyright (c) Microsoft Corporation. MIT License.");
  });
});
