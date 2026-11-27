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

test("maps the real /v1/subscription response", () => {
  const result = mapSubscription({
    object: "subscription",
    active: true,
    models: ["antislop"],
    token_counting: "output_only",
    monthly: { limit_tokens: 100000000, used_tokens: 20000000, reserved_tokens: 5000000, remaining_tokens: 75000000, resets_at: "2026-12-27T15:40:14.000Z" },
    rolling_window: { hours: 5, limit_tokens: 15000000, used_tokens: 3000000, reserved_tokens: 0, remaining_tokens: 12000000, resets_at: "2026-11-27T21:09:36.686Z" },
    overage: "prepaid_credit",
  });
  assert.deepEqual(result, {
    ok: true,
    planLabel: "RawModels · antislop",
    windows: [
      { kind: "five-hour", id: "five-hour", label: "5 hours", usedPercent: 20, resetsAt: "2026-11-27T21:09:36.686Z", model: null, cost: null },
      { kind: "custom", id: "monthly", label: "Monthly", usedPercent: 25, resetsAt: "2026-12-27T15:40:14.000Z", model: null, cost: null },
    ],
  });
});

test("inactive subscription has no windows", () => {
  assert.deepEqual(mapSubscription({ object: "subscription", active: false }), { ok: true, planLabel: "No subscription", windows: [] });
});

test("rounds percent to one decimal", () => {
  const result = mapSubscription({ object: "subscription", active: true, models: [], rolling_window: { hours: 5, limit_tokens: 15000000, used_tokens: 283, reserved_tokens: 0 }, monthly: { limit_tokens: 3, used_tokens: 1, reserved_tokens: 0 } });
  assert.deepEqual(result.windows.map((w) => w.usedPercent), [0, 33.3]);
  assert.equal(result.planLabel, "RawModels");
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
