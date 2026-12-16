import { json, readSessionToken } from "@/lib/http";
import { fetchCall, RetellError, retellKey } from "@/lib/retell";
import { getSession, readTokenMatches, saveScore } from "@/lib/sessions";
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

  if (!retellKey()) {
    return json({ error: "Retell isn't connected yet, so this call can't be scored." }, 503);
  }

  try {
    const call = await fetchCall(id);
    if (call.failed) return json({ ready: false, failed: true, message: call.message, status: call.status });
    if (!call.ready || !call.scorecard) {
      return json({ ready: false, status: call.status || "scoring" });
    }
    await saveScore({
      callId: id,
      scorecard: call.scorecard,
      turns: call.turns,
      transcript: call.transcript,
    });
    return json({ ready: true, scorecard: call.scorecard, transcript: call.turns });
  } catch (error) {
    if (error instanceof RetellError) {
      console.error("get-call failed", error.status);
      return json({ error: error.message }, error.status);
    }
    console.error("get-call failed");
    return json({ error: "The scorecard didn't load. Try again." }, 502);
  }
}
