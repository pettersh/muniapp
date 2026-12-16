// Writes dist/health-limits.json from healthLimits and metricNames, so that infra/tests/alert-limits.bats
// can check the alert rules against the same numbers and names (feature 8 research R9, FR-024).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
const { healthLimits, metricNames } = await import(
  pathToFileURL(path.join(dist, "api", "health.js")).href
);
fs.writeFileSync(
  path.join(dist, "health-limits.json"),
  JSON.stringify({ healthLimits, metricNames }, null, 2) + "\n",
);
