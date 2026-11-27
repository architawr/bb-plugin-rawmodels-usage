// Host entry: runs on each machine. Reads the RawModels credential that pi stores
// after `/login rawmodels` (~/.pi/agent/auth.json, or $PI_CODING_AGENT_DIR/auth.json),
// falling back to RAWMODELS_API_KEY, and calls GET /v1/subscription. The key stays here.
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { experimental_defineHostEntry } from "@get-bb/plugin-sdk/host";
import { hostContract, type FetchOutput } from "./contract.js";

const BASE_URL = (process.env.RAWMODELS_BASE_URL ?? "https://www.rawmodels.ai").replace(/\/$/, "");
const REQUEST_TIMEOUT_MS = 15_000;

type Credential = { key: string; source: "pi-oauth" | "pi-api-key" | "env" };

function agentDir(): string {
  const dir = process.env.PI_CODING_AGENT_DIR?.trim();
  if (!dir) return join(homedir(), ".pi", "agent");
  return dir.startsWith("~") ? join(homedir(), dir.slice(1)) : dir;
}

async function readCredential(): Promise<Credential | null> {
  try {
    const raw = await readFile(join(agentDir(), "auth.json"), "utf8");
    const entry = (JSON.parse(raw.replace(/^﻿/, "")) as Record<string, unknown>).rawmodels as
      | { type?: unknown; access?: unknown; key?: unknown }
      | undefined;
    if (entry?.type === "oauth" && typeof entry.access === "string" && entry.access) {
      return { key: entry.access, source: "pi-oauth" };
    }
    if (entry?.type === "api_key" && typeof entry.key === "string" && entry.key && !entry.key.startsWith("$")) {
      return { key: entry.key, source: "pi-api-key" };
    }
  } catch {
    // No pi auth file or unreadable: fall through to the environment.
  }
  const env = process.env.RAWMODELS_API_KEY?.trim();
  return env ? { key: env, source: "env" } : null;
}

async function fetchSubscription(signal: AbortSignal): Promise<FetchOutput> {
  const credential = await readCredential();
  if (!credential) return { status: "no_credential" };
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${BASE_URL}/v1/subscription`, {
      headers: { Authorization: `Bearer ${credential.key}`, Accept: "application/json" },
      signal: AbortSignal.any([signal, timeout]),
    });
    if (response.status === 401 || response.status === 403) {
      return { status: "unauthenticated", httpStatus: response.status };
    }
    const text = await response.text();
    if (!response.ok) {
      return { status: "error", message: `HTTP ${response.status}: ${text.slice(0, 300)}` };
    }
    try {
      return { status: "ok", body: JSON.parse(text) };
    } catch {
      return { status: "error", message: `Unexpected response: ${text.slice(0, 300)}` };
    }
  } catch (error) {
    const message = timeout.aborted ? "RawModels did not answer in time." : error instanceof Error ? error.message : String(error);
    return { status: "error", message };
  }
}

export default experimental_defineHostEntry({
  contract: hostContract,
  handlers: {
    probe: async () => {
      const credential = await readCredential();
      return { hasCredential: credential !== null, source: credential?.source ?? ("none" as const) };
    },
    fetchSubscription: async (_input, context) => fetchSubscription(context.signal),
  },
});
