// Maps the GET /v1/subscription body to provider-usage windows.
//
// RawModels documents the content (monthly and 5-hour output-token limits, used,
// reserved, remaining, reset times) but not the exact field names, so the mapper
// looks for window-like objects instead of fixed paths.
import type { UsageWindow } from "./contract.js";

export type MappedSubscription =
  | { ok: true; planLabel: string | null; windows: UsageWindow[] }
  | { ok: false; message: string };

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

function pick(obj: Json, names: string[]): number | null {
  for (const name of names) {
    const value = num(obj[name]);
    if (value !== null) return value;
  }
  return null;
}

function resetOf(obj: Json): string | null {
  for (const name of ["resets_at", "reset_at", "resetsAt", "resetAt", "reset", "period_end", "ends_at", "window_end"]) {
    const value = obj[name];
    if (typeof value === "string" && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
    if (typeof value === "number" && value > 0) return new Date(value < 1e12 ? value * 1000 : value).toISOString();
  }
  return null;
}

function classify(path: string): { kind: UsageWindow["kind"]; id: string; label: string } | null {
  const p = path.toLowerCase();
  if (/(5h|five|5_hour|5-hour|hour|window|rolling)/.test(p)) return { kind: "five-hour", id: "five-hour", label: "5 hours" };
  if (/(month|monthly|period|billing|cycle)/.test(p)) return { kind: "custom", id: "monthly", label: "Monthly" };
  if (/(week)/.test(p)) return { kind: "weekly", id: "weekly", label: "Weekly" };
  if (/(day|daily)/.test(p)) return { kind: "daily", id: "daily", label: "Daily" };
  return null;
}

function windowFrom(obj: Json, path: string): UsageWindow | null {
  const limit = pick(obj, ["limit", "limit_tokens", "allowance", "total", "max", "quota", "output_limit", "tokens_limit"]);
  if (limit === null || limit <= 0) return null;
  let used = pick(obj, ["used", "used_tokens", "consumed", "output_used", "tokens_used"]);
  const reserved = pick(obj, ["reserved", "reserved_tokens"]) ?? 0;
  const remaining = pick(obj, ["remaining", "remaining_tokens", "left", "available"]);
  if (used === null && remaining !== null) used = Math.max(0, limit - remaining - reserved);
  if (used === null) return null;
  const name = classify(path);
  if (!name) return null;
  return {
    ...name,
    usedPercent: Math.max(0, ((used + reserved) / limit) * 100),
    resetsAt: resetOf(obj),
    model: null,
    cost: null,
  };
}

export function mapSubscription(body: unknown): MappedSubscription {
  if (!isObject(body)) return { ok: false, message: "RawModels returned an unexpected subscription response." };
  const windows = new Map<string, UsageWindow>();
  const visit = (value: unknown, path: string, depth: number) => {
    if (!isObject(value) || depth > 4) return;
    const window = windowFrom(value, path);
    if (window && !windows.has(window.id)) windows.set(window.id, window);
    for (const [key, child] of Object.entries(value)) visit(child, `${path}.${key}`, depth + 1);
  };
  visit(body, "", 0);

  const active = body.active ?? body.subscribed ?? body.has_subscription;
  if (windows.size === 0) {
    if (active === false || body.subscription === null || body.status === "none") {
      return { ok: true, planLabel: "No subscription", windows: [] };
    }
    return { ok: false, message: "Could not read limits from the RawModels subscription response." };
  }
  const planName = [body.plan, body.plan_name, body.tier, isObject(body.subscription) ? body.subscription.plan : undefined].find(
    (v): v is string => typeof v === "string" && v.length > 0,
  );
  const order = ["five-hour", "daily", "weekly", "monthly"];
  return {
    ok: true,
    planLabel: planName ?? "Subscription",
    windows: [...windows.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)),
  };
}
