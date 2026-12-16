import type { Turn } from "@/lib/scorecard";

export type LiveState = {
  turns: Turn[];
  endCallId: string | null;
};

export function emptyLive(): LiveState {
  return { turns: [], endCallId: null };
}

export function noteRealtimeEvent(state: LiveState, event: unknown): LiveState {
  if (!event || typeof event !== "object") return state;
  const row = event as Record<string, unknown>;
  const type = typeof row.type === "string" ? row.type : "";
  if (type === "conversation.item.input_audio_transcription.completed" && typeof row.transcript === "string") {
    return { ...state, turns: pushTurn(state.turns, "user", row.transcript) };
  }
  if (type === "response.output_audio_transcript.done" && typeof row.transcript === "string") {
    return { ...state, turns: pushTurn(state.turns, "agent", row.transcript) };
  }
  if (type === "response.done") {
    const callId = endCallId(row.response);
    if (!callId || state.endCallId) return state;
    return { ...state, endCallId: callId };
  }
  return state;
}

export function endCallOutput(callId: string): string {
  return JSON.stringify({
    type: "conversation.item.create",
    item: {
      type: "function_call_output",
      call_id: callId,
      output: "{\"ok\":true}",
    },
  });
}

function endCallId(response: unknown): string | null {
  if (!response || typeof response !== "object") return null;
  const output = (response as { output?: unknown }).output;
  if (!Array.isArray(output)) return null;
  for (const item of output) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (row.type === "function_call" && row.name === "end_call" && typeof row.call_id === "string") {
      return row.call_id;
    }
  }
  return null;
}

function pushTurn(turns: Turn[], role: Turn["role"], text: string): Turn[] {
  const content = text.trim().slice(0, 2000);
  if (!content) return turns;
  const last = turns[turns.length - 1];
  if (last && last.role === role && last.content === content) return turns;
  const next = turns.length >= 500 ? turns.slice(1) : turns.slice();
  next.push({ role, content });
  return next;
}
