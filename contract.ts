// Contracts shared by the server entry (server.ts) and the host entry (host.ts).
//
// The host entry runs on each enrolled machine. It reads the RawModels credential
// that pi saved after `/login rawmodels` and calls GET /v1/subscription there, so the
// key never leaves the machine. Only the parsed usage crosses to the server.
import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

// ---------- host RPC (server -> machine) ----------

export const probeOutputSchema = z.object({
  /** A RawModels credential exists for pi on this machine (or RAWMODELS_API_KEY is set). */
  hasCredential: z.boolean(),
  source: z.enum(["pi-oauth", "pi-api-key", "env", "none"]),
});

export const fetchOutputSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    /** Response body of GET /v1/subscription; credentials are never included. */
    body: z.unknown(),
  }),
  z.object({ status: z.literal("no_credential") }),
  z.object({ status: z.literal("unauthenticated"), httpStatus: z.number().int() }),
  z.object({ status: z.literal("error"), message: z.string() }),
]);
export type FetchOutput = z.infer<typeof fetchOutputSchema>;

export const hostContract = defineRpcContract({
  probe: {
    input: z.object({}).strict(),
    output: probeOutputSchema,
    experimental_retryable: true,
  },
  fetchSubscription: {
    input: z.object({}).strict(),
    output: fetchOutputSchema,
    experimental_retryable: true,
  },
});

// ---------- provider-usage source contract (copied from bb's provider-usage plugin) ----------

const usagePlanSchema = z.object({
  id: z.string().min(1),
  multiplier: z.number().int().positive().nullable(),
});
const accountFields = {
  plan: usagePlanSchema.nullable().default(null),
  accountEmail: z.string().nullable(),
  planLabel: z.string().nullable(),
};
const usageWindowSchema = z.object({
  kind: z.enum(["five-hour", "daily", "weekly", "custom"]).default("custom"),
  id: z.string().min(1),
  label: z.string().min(1),
  usedPercent: z.number().nonnegative(),
  resetsAt: z.string().nullable(),
  model: z.string().nullable(),
  cost: z
    .object({
      usedUsdCents: z.number().nonnegative(),
      limitUsdCents: z.number().positive(),
    })
    .nullable(),
});
export type UsageWindow = z.infer<typeof usageWindowSchema>;
const usageSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), ...accountFields, windows: z.array(usageWindowSchema) }),
  z.object({ status: z.literal("not_installed"), ...accountFields }),
  z.object({ status: z.literal("unauthenticated"), ...accountFields }),
  z.object({ status: z.literal("expired"), ...accountFields }),
  z.object({ status: z.literal("error"), ...accountFields, message: z.string() }),
]);
const accountKeySchema = z.string().min(1).nullable().default(null);
const usageResourceSchema = z.object({
  accountKey: accountKeySchema,
  id: z.string().min(1),
  providerId: z.string().min(1),
  label: z.string().min(1),
  scope: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("shared") }),
    z.object({ kind: z.literal("host"), hostId: z.string().min(1), hostName: z.string().min(1) }),
  ]),
});
export const usageMeasurementSchema = z.object({
  accountKey: accountKeySchema,
  observedAt: z.number().int().nonnegative().nullable(),
  usage: usageSchema,
});
export type UsageMeasurement = z.infer<typeof usageMeasurementSchema>;
export type UsageResource = z.infer<typeof usageResourceSchema>;

export const USAGE_LIST_METHOD = "provider-usage.v1.listResources";
export const USAGE_FETCH_METHOD = "provider-usage.v1.getResource";
export const RAW_METHOD = "rawmodels-usage.v1.raw";

export const usageSourceRpcContract = defineRpcContract({
  [USAGE_LIST_METHOD]: {
    input: z.object({}),
    output: z.object({ label: z.string().min(1).optional(), resources: z.array(usageResourceSchema) }),
    experimental_description:
      "Cheap complete inventory of resources owned by this source. Reads local metadata only; never refreshes quota or contacts providers. IDs are stable and source-local. Resource order is display order. Shared label preserves empty groups. Resources may disappear between list and fetch.",
  },
  [USAGE_FETCH_METHOD]: {
    input: z.object({ resourceId: z.string().min(1), refresh: z.boolean() }),
    output: usageMeasurementSchema,
    experimental_description:
      "Returns actual usage for exactly one listed resource, even when refresh is false. False permits cached observations; true requests a fresh attempt. Never collects other resources as a side effect. A removed resource fails the RPC; consumers relist. Per-account authentication and collection failures are usage states. observedAt is the last successful measurement time.",
  },
});

export const debugRpcContract = defineRpcContract({
  [RAW_METHOD]: {
    input: z.object({ hostId: z.string().min(1) }),
    output: fetchOutputSchema,
    experimental_description:
      "Diagnostics: the raw GET /v1/subscription body as seen from one machine. Never includes credentials.",
  },
});
