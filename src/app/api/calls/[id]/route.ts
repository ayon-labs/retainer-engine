import { json, PayloadError, readJson, readSessionToken, rejectCrossSite } from "@/lib/http";
import { MISSING_KEY_MESSAGE, OpenAIError, openaiKey, scoreTranscript } from "@/lib/openai";
import { transcriptText, type Turn } from "@/lib/scorecard";
import { claimScore, getSession, readTokenMatches, releaseScoreClaim, saveScore } from "@/lib/sessions";
import { readStoredAnalysis } from "@/lib/scorecard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CALL_ID = /^call_[A-Za-z0-9]{8,80}$/;

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!CALL_ID.test(id)) return json({ error: "That call id isn't valid." }, 400);

  const session = await getSession(id);
  if (!session || !readTokenMatches(session.read_token_hash, readSessionToken(request))) {
    return json({ error: "That practice call isn't on this server." }, 404);
  }

  const stored = readStoredAnalysis(session.analysis);
  if (stored?.scorecard) {
    return json({ ready: true, scorecard: stored.scorecard, transcript: stored.turns });
  }
  return json({ ready: false, status: "scoring" });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;

  const { id } = await context.params;
  if (!CALL_ID.test(id)) return json({ error: "That call id isn't valid." }, 400);

  const session = await getSession(id);
  if (!session || !readTokenMatches(session.read_token_hash, readSessionToken(request))) {
    return json({ error: "That practice call isn't on this server." }, 404);
  }

  const stored = readStoredAnalysis(session.analysis);
  if (stored?.scorecard) {
    return json({ ready: true, scorecard: stored.scorecard, transcript: stored.turns });
  }

  let body: unknown;
  try {
    body = await readJson(request, 120_000);
  } catch (error) {
    if (error instanceof PayloadError) return json({ error: error.message }, 400);
    return json({ error: "Send the transcript as JSON." }, 400);
  }

  const turns = cleanTurns(body);
  if (!turns) return json({ error: "There isn't a transcript to score yet." }, 400);
  if (!openaiKey()) return json({ error: MISSING_KEY_MESSAGE }, 503);

  const claimed = await claimScore(id);
  if (!claimed) {
    const again = await getSession(id);
    const ready = readStoredAnalysis(again?.analysis);
    if (ready?.scorecard) return json({ ready: true, scorecard: ready.scorecard, transcript: ready.turns });
    return json({ ready: false, status: "scoring" });
  }

  try {
    const scorecard = await scoreTranscript(turns);
    await saveScore({
      callId: id,
      scorecard,
      turns,
      transcript: transcriptText(turns, ""),
    });
    return json({ ready: true, scorecard, transcript: turns });
  } catch (error) {
    await releaseScoreClaim(id);
    if (error instanceof OpenAIError) {
      console.error("score failed", error.status);
      return json({ error: error.message }, error.status);
    }
    console.error("score failed");
    return json({ error: "The scorecard didn't load. Try again." }, 502);
  }
}

function cleanTurns(value: unknown): Turn[] | null {
  if (!value || typeof value !== "object") return null;
  const turns = (value as { turns?: unknown }).turns;
  if (!Array.isArray(turns) || turns.length === 0 || turns.length > 500) return null;
  const clean: Turn[] = [];
  for (const turn of turns) {
    if (!turn || typeof turn !== "object") continue;
    const row = turn as Record<string, unknown>;
    if ((row.role !== "agent" && row.role !== "user") || typeof row.content !== "string") continue;
    const content = row.content.trim().slice(0, 2000);
    if (!content) continue;
    clean.push({ role: row.role, content });
  }
  return clean.length > 0 ? clean : null;
}
