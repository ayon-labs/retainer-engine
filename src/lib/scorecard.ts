export type StageScore = {
  key: string;
  label: string;
  score: number | null;
};

export type Scorecard = {
  booked: boolean | null;
  decisionMakersConfirmed: boolean | null;
  stages: StageScore[];
  overall: number | null;
  objections: string | null;
  biggestMistake: string | null;
  whatToSayInstead: string | null;
};

export type Turn = {
  role: "agent" | "user";
  content: string;
};

const STAGES: { key: string; label: string }[] = [
  { key: "frame_score", label: "Frame" },
  { key: "discovery_score", label: "Discovery" },
  { key: "objection_handling_score", label: "Objection handling" },
  { key: "pitch_score", label: "Pitch" },
  { key: "booking_tiedown_score", label: "Booking tie-down" },
  { key: "tonality_control_score", label: "Tonality and control" },
];

export function scoreFromCustom(data: unknown): Scorecard {
  const source = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  return {
    booked: asBool(source.booked),
    decisionMakersConfirmed: asBool(source.all_decision_makers_confirmed),
    stages: STAGES.map((stage) => ({ ...stage, score: asScore(source[stage.key]) })),
    overall: asScore(source.overall_score),
    objections: asText(source.objections_raised),
    biggestMistake: asText(source.biggest_mistake),
    whatToSayInstead: asText(source.what_to_say_instead),
  };
}

export function turnsFromCall(payload: unknown): Turn[] {
  if (!payload || typeof payload !== "object") return [];
  const call = payload as Record<string, unknown>;
  if (Array.isArray(call.transcript_object)) {
    const turns: Turn[] = [];
    for (const item of call.transcript_object) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      if ((row.role !== "agent" && row.role !== "user") || typeof row.content !== "string") continue;
      const content = row.content.trim().slice(0, 2000);
      if (!content) continue;
      turns.push({ role: row.role, content });
      if (turns.length >= 500) break;
    }
    if (turns.length > 0) return turns;
  }
  if (typeof call.transcript !== "string") return [];
  const turns: Turn[] = [];
  for (const line of call.transcript.split("\n")) {
    const match = /^(Agent|User):\s*(.*)$/.exec(line.trim());
    if (!match) continue;
    const content = (match[2] ?? "").trim().slice(0, 2000);
    if (!content) continue;
    turns.push({ role: match[1] === "Agent" ? "agent" : "user", content });
    if (turns.length >= 500) break;
  }
  return turns;
}

export function transcriptText(turns: Turn[], fallback: unknown): string {
  if (turns.length > 0) {
    return turns
      .map((turn) => `${turn.role === "agent" ? "Agent" : "User"}: ${turn.content}`)
      .join("\n")
      .slice(0, 80_000);
  }
  return typeof fallback === "string" ? fallback.slice(0, 80_000) : "";
}

export function readStoredAnalysis(value: unknown): { scorecard: Scorecard; turns: Turn[] } | null {
  const parsed = typeof value === "string" ? safeParse(value) : value;
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  if (!record.scorecard || typeof record.scorecard !== "object") return null;
  const card = record.scorecard as Scorecard;
  const turns: Turn[] = [];
  if (Array.isArray(record.turns)) {
    for (const turn of record.turns) {
      if (!turn || typeof turn !== "object") continue;
      const row = turn as Record<string, unknown>;
      if ((row.role !== "agent" && row.role !== "user") || typeof row.content !== "string") continue;
      turns.push({ role: row.role, content: row.content.slice(0, 2000) });
    }
  }
  return { scorecard: card, turns };
}

function safeParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function asScore(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(number)) return null;
  return Math.min(10, Math.max(0, Math.round(number * 10) / 10));
}

function asBool(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "yes") return true;
  if (value === "false" || value === "no") return false;
  return null;
}

function asText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text ? text.slice(0, 2000) : null;
}
