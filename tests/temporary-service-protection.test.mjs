import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const frontend = read("../site/assets/js/community-app.js");
const guardian = read("../supabase/functions/langblue-traffic-guardian/index.ts");
const schedule = read("../.github/workflows/langblue-traffic-guardian.yml");

test("expired maintenance states do not keep the public site covered", () => {
  assert.match(frontend, /const hasNotExpired = !data\?\.ends_at \|\| new Date\(data\.ends_at\)\.getTime\(\) > Date\.now\(\)/);
  assert.match(frontend, /data\.mode !== 'open' && hasNotExpired/);
});

test("one-off telemetry and media cleanup failures are degraded, not emergency", () => {
  assert.match(guardian, /cleanupMedia\(client\)\.then\([\s\S]*?\.catch\(/);
  assert.match(guardian, /const healthy = supabaseHealthy && githubHealthy && !dbPressure/);
  assert.doesNotMatch(guardian, /const healthy = supabaseHealthy && githubHealthy && !metricsResult\.error/);
});

test("scheduled maintenance runs only Thursday 23:59 to Friday 00:15 Tehran time", () => {
  assert.match(schedule, /- cron: "29 20 \* \* 4"/);
  assert.match(schedule, /- cron: "45 20 \* \* 4"/);
  assert.match(schedule, /- cron: "14 \* \* \* \*"/);
  assert.doesNotMatch(schedule, /- cron: "29 20 \* \* \*"/);
  assert.doesNotMatch(schedule, /- cron: "44 \* \* \* \*"/);
  assert.match(guardian, /startedAt\.getTime\(\) \+ 16 \* 60000/);
});
