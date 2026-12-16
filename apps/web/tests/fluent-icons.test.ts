// @vitest-environment node
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { iconModulePath, renderIconModule } from "../scripts/icons";
import { fluentIcons } from "../src/components/fluent-icons";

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

  it("has the icons My Day and its suggestions use (feature 5 research R8, R11)", () => {
    expect(fluentIcons.weatherSunny.length).toBeGreaterThan(0);
    expect(fluentIcons.lightbulb.length).toBeGreaterThan(0);
  });

  it("has the bells reminders and notifications use (feature 6 contracts/screens.md)", () => {
    expect(fluentIcons.alert.length).toBeGreaterThan(0);
    expect(fluentIcons.alertOff.length).toBeGreaterThan(0);
  });

  it("has the icon of Usage and health (feature 7 contracts/screens.md)", () => {
    expect(fluentIcons.dataUsage.length).toBeGreaterThan(0);
  });

  it("has the icon of a warning in the decision support (feature 7b contracts/screens.md)", () => {
    expect(fluentIcons.warning.length).toBeGreaterThan(0);
  });
});
