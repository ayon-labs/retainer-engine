import type { Setup } from "@/lib/setup";
import { scoreFromCustom, transcriptText, turnsFromCall, type Scorecard, type Turn } from "@/lib/scorecard";

export const AGENT_ID = "agent_8c36b7f33c036d26491f5cf312";
export const CREATE_WEB_CALL_URL = "https://api.retellai.com/v3/create-web-call";

export const MISSING_KEY_MESSAGE =
  "Retell isn't connected yet. Add RETELL_API_KEY on this chat's Secrets card. Create the key in the Retell dashboard under API keys, then start the call again.";

export function retellKey(): string {
  return process.env.RETELL_API_KEY?.trim() ?? "";
}

export function retellCreateBody(setup: Setup) {
  return {
    agent_id: AGENT_ID,
    retell_llm_dynamic_variables: {
      difficulty: setup.difficulty,
      archetype: setup.archetype,
      call_type: setup.callType,
      form_bottleneck: setup.formBottleneck,
      gatekeeper: setup.gatekeeper,
      prospect_name: setup.prospect.name,
      firm_name: setup.prospect.firm,
      market: setup.prospect.market,
    },
  };
}

export type IceServer = {
  urls: string | string[];
  username?: string;
  credential?: string;
};

export type CreatedCall = {
  callId: string;
  accessToken: string;
  transport: string;
  iceServers: IceServer[];
};

export class RetellError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "RetellError";
    this.status = status;
  }
}

export async function createWebCall(setup: Setup): Promise<CreatedCall> {
  const key = retellKey();
  if (!key) throw new RetellError(503, MISSING_KEY_MESSAGE);
  let response: Response;
  try {
    response = await fetch(CREATE_WEB_CALL_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(retellCreateBody(setup)),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  } catch {
    throw new RetellError(502, "Retell didn't respond. Try the call again in a moment.");
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new RetellError(response.status === 401 || response.status === 403 ? 503 : 502, retellFailure(response.status, payload));
  }
  if (!payload || typeof payload !== "object") {
    throw new RetellError(502, "Retell didn't return a call.");
  }
  const body = payload as Record<string, unknown>;
  if (typeof body.call_id !== "string" || typeof body.access_token !== "string") {
    throw new RetellError(502, "Retell didn't return a call token.");
  }
  const transport = typeof body.transport === "string" ? body.transport : "gateway";
  return {
    callId: body.call_id,
    accessToken: body.access_token,
    transport,
    iceServers: sanitizeIceServers(body.ice_servers),
  };
}

export type FetchedCall = {
  ready: boolean;
  failed: boolean;
  message: string;
  scorecard: Scorecard | null;
  turns: Turn[];
  transcript: string;
  status: string;
};

export async function fetchCall(callId: string): Promise<FetchedCall> {
  const key = retellKey();
  if (!key) throw new RetellError(503, MISSING_KEY_MESSAGE);
  let response: Response;
  try {
    response = await fetch(`https://api.retellai.com/v2/get-call/${encodeURIComponent(callId)}`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch {
    throw new RetellError(502, "Retell didn't respond while scoring the call.");
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || typeof payload !== "object") {
    throw new RetellError(response.status === 401 || response.status === 403 ? 503 : 502, retellFailure(response.status, payload));
  }
  const body = payload as Record<string, unknown>;
  const status = typeof body.call_status === "string" ? body.call_status : "";
  const analysis = body.call_analysis;
  const custom =
    analysis && typeof analysis === "object"
      ? (analysis as Record<string, unknown>).custom_analysis_data
      : null;
  const ready = custom != null && typeof custom === "object";
  const turns = turnsFromCall(body);
  return {
    ready,
    failed: !ready && status === "error",
    message: !ready && status === "error" ? "Retell ended the call before a scorecard was ready." : "",
    scorecard: ready ? scoreFromCustom(custom) : null,
    turns,
    transcript: transcriptText(turns, body.transcript),
    status,
  };
}

export function sanitizeIceServers(value: unknown): IceServer[] {
  if (!Array.isArray(value)) return [];
  const servers: IceServer[] = [];
  for (const item of value.slice(0, 8)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const urls = row.urls;
    const urlsOk =
      typeof urls === "string" || (Array.isArray(urls) && urls.every((url) => typeof url === "string"));
    if (!urlsOk) continue;
    const server: IceServer = { urls: urls as string | string[] };
    if (typeof row.username === "string") server.username = row.username.slice(0, 200);
    if (typeof row.credential === "string") server.credential = row.credential.slice(0, 400);
    servers.push(server);
  }
  return servers;
}

function retellFailure(status: number, payload: unknown): string {
  if (status === 401 || status === 403) {
    return "Retell rejected the API key. Check RETELL_API_KEY on the Secrets card.";
  }
  if (status === 402) return "Retell refused the call. The workspace may be out of credits.";
  const message =
    payload && typeof payload === "object" && typeof (payload as { message?: unknown }).message === "string"
      ? (payload as { message: string }).message.slice(0, 180)
      : "";
  if (message && !/key|token|bearer|secret/i.test(message)) {
    return `Retell couldn't complete that request. ${message}`;
  }
  return "Retell couldn't complete that request. Try again in a moment.";
}
