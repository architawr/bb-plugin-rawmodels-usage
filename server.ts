// RawModels usage: publishes the RawModels subscription allowance (5-hour and monthly
// output-token windows) as a provider-usage source, so it appears in bb's usage card
// next to Claude Code and Codex. Collection happens on each machine (host.ts); this
// entry only lists machines that have a RawModels login and maps the response.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import {
  RAW_METHOD,
  USAGE_FETCH_METHOD,
  USAGE_LIST_METHOD,
  debugRpcContract,
  hostContract,
  usageMeasurementSchema,
  usageSourceRpcContract,
  type FetchOutput,
  type UsageMeasurement,
  type UsageResource,
} from "./contract.js";
import { mapSubscription } from "./mapping.js";

const PROVIDER_ID = "pi";
const LABEL = "RawModels";
const CACHE_TTL_MS = 60_000;
const PROBE_TTL_MS = 5 * 60_000;

export default async function rawmodelsUsage(bb: BbPluginApi) {
  const host = bb.hosts.experimental_client({ contract: hostContract });
  const cache = new Map<string, UsageMeasurement>();
  const probes = new Map<string, { at: number; has: boolean }>();
  const inflight = new Map<string, Promise<UsageMeasurement>>();

  const hasCredential = async (hostId: string): Promise<boolean> => {
    const known = probes.get(hostId);
    if (known && Date.now() - known.at < PROBE_TTL_MS) return known.has;
    try {
      const result = await host.call("probe", {}, { hostId, signal: AbortSignal.timeout(5_000) });
      probes.set(hostId, { at: Date.now(), has: result.hasCredential });
      return result.hasCredential;
    } catch {
      return known?.has ?? false;
    }
  };

  const measure = (hostId: string, output: FetchOutput, previous: UsageMeasurement | undefined): UsageMeasurement => {
    const base = { plan: null, accountEmail: null, planLabel: null };
    const keep = { accountKey: previous?.accountKey ?? null, observedAt: previous?.observedAt ?? null };
    switch (output.status) {
      case "ok": {
        const mapped = mapSubscription(output.body);
        if (!mapped.ok) return { ...keep, usage: { ...base, status: "error", message: mapped.message } };
        return usageMeasurementSchema.parse({
          accountKey: null,
          observedAt: Date.now(),
          usage: { ...base, planLabel: mapped.planLabel, status: "ok", windows: mapped.windows },
        });
      }
      case "no_credential":
        probes.set(hostId, { at: Date.now(), has: false });
        return { ...keep, usage: { ...base, status: "unauthenticated" } };
      case "unauthenticated":
        return { ...keep, usage: { ...base, status: "expired" } };
      case "error":
        return { ...keep, usage: { ...base, status: "error", message: output.message } };
    }
  };

  const load = async (hostId: string, refresh: boolean): Promise<UsageMeasurement> => {
    const previous = cache.get(hostId);
    if (
      !refresh &&
      previous?.usage.status === "ok" &&
      previous.observedAt !== null &&
      Date.now() - previous.observedAt < CACHE_TTL_MS
    ) {
      return previous;
    }
    const machine = await bb.sdk.hosts.get({ hostId }).catch(() => null);
    if (!machine) throw new Error("Usage resource no longer exists.");
    if (machine.status === "disconnected") {
      return {
        accountKey: previous?.accountKey ?? null,
        observedAt: previous?.observedAt ?? null,
        usage: { plan: null, accountEmail: null, planLabel: null, status: "error", message: "Machine is disconnected." },
      };
    }
    let output: FetchOutput;
    try {
      output = await host.call("fetchSubscription", {}, { hostId });
    } catch (error) {
      output = { status: "error", message: error instanceof Error ? error.message : String(error) };
    }
    const result = measure(hostId, output, previous);
    cache.set(hostId, result);
    return result;
  };

  bb.rpc.register(
    usageSourceRpcContract,
    {
      async [USAGE_LIST_METHOD]() {
        const machines = await bb.sdk.hosts.list();
        const connected = machines.filter((m) => m.status !== "disconnected");
        const checks = await Promise.all(connected.map(async (m) => ((await hasCredential(m.id)) ? m : null)));
        const resources: UsageResource[] = checks
          .filter((m): m is NonNullable<typeof m> => m !== null)
          .map((m) => ({
            id: m.id,
            accountKey: cache.get(m.id)?.accountKey ?? null,
            providerId: PROVIDER_ID,
            label: LABEL,
            scope: { kind: "host" as const, hostId: m.id, hostName: m.name },
          }));
        return { resources };
      },
      async [USAGE_FETCH_METHOD]({ resourceId, refresh }) {
        const running = inflight.get(resourceId);
        if (running && !refresh) return running;
        const promise = load(resourceId, refresh).finally(() => inflight.delete(resourceId));
        inflight.set(resourceId, promise);
        return promise;
      },
    },
    {
      experimental_discoverable: true,
      experimental_description:
        "RawModels subscription allowance (5-hour and monthly output tokens) for machines where pi is logged in to RawModels.",
    },
  );

  bb.rpc.register(
    debugRpcContract,
    {
      async [RAW_METHOD]({ hostId }) {
        return host.call("fetchSubscription", {}, { hostId });
      },
    },
    {
      experimental_discoverable: true,
      experimental_description: "Diagnostics for the RawModels usage source. Never returns credentials.",
    },
  );
}
