import { randomBytes } from "node:crypto";
import { fillPrompt } from "@/lib/prospect-prompt";
import { realtimeFailureMessage } from "@/lib/realtime-error";
import { scoreFromCustom, transcriptText, type Scorecard, type Turn } from "@/lib/scorecard";
import type { ProspectGender } from "@/lib/prospects";
import type { Setup } from "@/lib/setup";

export const REALTIME_MODEL = "gpt-realtime-2.1";
export const MAX_RESPONSE_TOKENS = 200;
export const MALE_REALTIME_VOICE = "cedar";
export const FEMALE_REALTIME_VOICE = "marin";

export function realtimeVoice(gender: ProspectGender): string {
  return gender === "male" ? MALE_REALTIME_VOICE : FEMALE_REALTIME_VOICE;
}
export const SCORE_MODEL = "gpt-4.1";
export const CLIENT_SECRET_URL = "https://api.openai.com/v1/realtime/client_secrets";
export const CHAT_URL = "https://api.openai.com/v1/chat/completions";

export const MISSING_KEY_MESSAGE = "Practice calls are being set up. Try again in a few minutes.";

export function openaiKey(): string {
  return process.env.OPENAI_API_KEY?.trim() ?? "";
}

export function newCallId(): string {
  return `call_${randomBytes(16).toString("hex")}`;
}

const END_CALL_TOOL = {
  type: "function",
  name: "end_call",
  description:
    "Hang up after you have spoken a short closing line. Use this when the setter is poor at high difficulty, when the gatekeeper will not transfer, or when the goodbye is done.",
  parameters: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
};

export function realtimeSession(setup: Setup) {
  return {
    type: "realtime",
    model: REALTIME_MODEL,
    instructions: fillPrompt(setup),
    max_output_tokens: MAX_RESPONSE_TOKENS,
    tools: [END_CALL_TOOL],
    tool_choice: "auto",
    audio: {
      input: {
        transcription: { model: "gpt-4o-mini-transcribe", language: "en" },
        noise_reduction: { type: "near_field" },
        turn_detection: {
          type: "semantic_vad",
          eagerness: "high",
          create_response: true,
          interrupt_response: true,
        },
      },
      output: { voice: realtimeVoice(setup.prospect.gender) },
    },
  };
}

export class OpenAIError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "OpenAIError";
    this.status = status;
  }
}

export async function mintClientSecret(setup: Setup, safetyId: string): Promise<{ secret: string; voice: string }> {
  const key = openaiKey();
  if (!key) throw new OpenAIError(503, MISSING_KEY_MESSAGE);
  let response: Response;
  try {
    response = await fetch(CLIENT_SECRET_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "OpenAI-Safety-Identifier": safetyId.slice(0, 128),
      },
      body: JSON.stringify({
        expires_after: { anchor: "created_at", seconds: 600 },
        session: realtimeSession(setup),
      }),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  } catch {
    throw new OpenAIError(502, "The practice line didn't respond. Try the call again in a moment.");
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new OpenAIError(response.status === 401 || response.status === 403 ? 503 : 502, openaiFailure(response.status, payload));
  }
  const value = payload && typeof payload === "object" ? (payload as { value?: unknown }).value : null;
  if (typeof value !== "string" || !value.startsWith("ek_")) {
    throw new OpenAIError(502, "The practice line didn't return a call token.");
  }
  const echoed = echoedVoice(payload);
  return { secret: value, voice: echoed || realtimeVoice(setup.prospect.gender) };
}

function echoedVoice(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const session = (payload as { session?: { audio?: { output?: { voice?: unknown } } } }).session;
  const voice = session?.audio?.output?.voice;
  return typeof voice === "string" ? voice : "";
}

const SCORE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "booked",
    "all_decision_makers_confirmed",
    "frame_score",
    "discovery_score",
    "objection_handling_score",
    "pitch_score",
    "booking_tiedown_score",
    "tonality_control_score",
    "overall_score",
    "objections_raised",
    "biggest_mistake",
    "what_to_say_instead",
  ],
  properties: {
    booked: {
      type: "boolean",
      description: "Did the setter get the attorney to agree to a specific strategy call day and time? Ignore anything said in coach mode.",
    },
    all_decision_makers_confirmed: {
      type: "boolean",
      description:
        "Did the setter ask about partners or other decision makers and secure that every decision maker will attend, or push the call until they can?",
    },
    frame_score: {
      type: "number",
      description:
        "0 to 10. Opening in the first 30 to 45 seconds: who they are, why they are calling, confirmed the bottleneck, asked for a few minutes, positioned the call as seeing if the firm is a fit.",
    },
    discovery_score: {
      type: "number",
      description:
        "0 to 10. Asked and followed up on cases per month, current acquisition, spend, cost per signed case, case mix, intake, partners, desired volume and why, past attempts and why they failed, timeline.",
    },
    objection_handling_score: {
      type: "number",
      description: "0 to 10. Acknowledged, asked a question, and redirected to the strategy call without arguing, rambling, or making up prices or guarantees.",
    },
    pitch_score: {
      type: "number",
      description:
        "0 to 10. Short pitch of about one to two minutes on why Retainer Engine is different from lead vendors and agencies, not a feature dump.",
    },
    booking_tiedown_score: {
      type: "number",
      description:
        "0 to 10. Offered specific times within 24 to 48 hours, confirmed email, computer for about an hour, invite acceptance, texts, and anything that could come up.",
    },
    tonality_control_score: {
      type: "number",
      description: "0 to 10. Confident, calm, conversational, kept control, did not sound scripted or get talked over.",
    },
    overall_score: {
      type: "number",
      description: "0 to 10 overall. 6 or higher means ready to dial live leads.",
    },
    objections_raised: { type: "string", description: "Comma separated objections and brush offs the attorney raised." },
    biggest_mistake: { type: "string", description: "The single moment that cost the setter the most, quoting what the setter said." },
    what_to_say_instead: { type: "string", description: "Exactly what the setter should have said at that moment, in plain spoken English." },
  },
};

export async function scoreTranscript(turns: Turn[]): Promise<Scorecard> {
  const key = openaiKey();
  if (!key) throw new OpenAIError(503, MISSING_KEY_MESSAGE);
  let response: Response;
  try {
    response = await fetch(CHAT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: SCORE_MODEL,
        temperature: 0.2,
        response_format: {
          type: "json_schema",
          json_schema: { name: "setter_scorecard", strict: true, schema: SCORE_SCHEMA },
        },
        messages: [
          {
            role: "system",
            content:
              "Score this practice call between a Retainer Engine setter and a fictional personal injury attorney. Use only the transcript. Ignore coach-mode feedback when deciding whether the call was booked. Return the scorecard fields.",
          },
          { role: "user", content: transcriptText(turns, "") || "(empty transcript)" },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
      cache: "no-store",
    });
  } catch {
    throw new OpenAIError(502, "The scorecard didn't finish. Try again in a moment.");
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || typeof payload !== "object") {
    throw new OpenAIError(response.status === 401 || response.status === 403 ? 503 : 502, openaiFailure(response.status, payload));
  }
  const content = (payload as { choices?: { message?: { content?: unknown } }[] }).choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new OpenAIError(502, "The scorecard didn't come back.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new OpenAIError(502, "The scorecard didn't come back.");
  }
  return scoreFromCustom(parsed);
}

function openaiFailure(status: number, payload: unknown): string {
  if (status === 401 || status === 403) return MISSING_KEY_MESSAGE;
  if (status === 429 || status >= 400) {
    const raw = payload && typeof payload === "object" ? JSON.stringify(payload) : "";
    const specific = realtimeFailureMessage(status, raw);
    if (!specific.endsWith(`(${status}).`)) return specific;
  }
  const message =
    payload && typeof payload === "object" && typeof (payload as { error?: { message?: unknown } }).error?.message === "string"
      ? (payload as { error: { message: string } }).error.message.slice(0, 180)
      : "";
  if (message && !/key|token|bearer|secret|sk-/i.test(message)) {
    return `The practice line couldn't complete that request. ${message}`;
  }
  return "The practice line couldn't complete that request. Try again in a moment.";
}
