import { test } from "node:test";
import assert from "node:assert/strict";
import { mapSubscription } from "../mapping.ts";

test("maps 5-hour and monthly windows with reserved tokens", () => {
  const result = mapSubscription({
    plan: "Code agent",
    five_hour: { limit: 15_000_000, used: 3_000_000, reserved: 0, remaining: 12_000_000, resets_at: "2026-11-28T03:00:00Z" },
    monthly: { limit: 100_000_000, used: 20_000_000, reserved: 5_000_000, remaining: 75_000_000, resets_at: "2026-12-27T00:00:00Z" },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.windows.map((w) => [w.id, w.usedPercent]), [["five-hour", 20], ["monthly", 25]]);
  assert.equal(result.windows[0].resetsAt, "2026-11-28T03:00:00.000Z");
  assert.equal(result.planLabel, "Code agent");
});

test("derives used from remaining", () => {
  const result = mapSubscription({ window_5h: { limit: 100, remaining: 40 }, month: { limit: 1000, remaining: 1000 } });
  assert.deepEqual(result.windows.map((w) => w.usedPercent), [60, 0]);
});

test("no subscription is ok with no windows", () => {
  assert.deepEqual(mapSubscription({ active: false }), { ok: true, planLabel: "No subscription", windows: [] });
});

test("unknown shape is an error, not zero usage", () => {
  assert.equal(mapSubscription({ foo: 1 }).ok, false);
  assert.equal(mapSubscription("nope").ok, false);
});
