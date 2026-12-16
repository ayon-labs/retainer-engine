import { clientIp, hashIp, json, PayloadError, readJson, rejectCrossSite } from "@/lib/http";
import { CALLS_PER_HOUR } from "@/lib/limits";
import { createWebCall, MISSING_KEY_MESSAGE, RetellError, retellKey } from "@/lib/retell";
import { hashReadToken, newReadToken, releaseAttempt, saveSession, takeAttempt } from "@/lib/sessions";
import { resolveSetup, SetupError } from "@/lib/setup";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;

  let body: unknown;
  try {
    body = await readJson(request);
  } catch (error) {
    if (error instanceof PayloadError) return json({ error: error.message }, 400);
    return json({ error: "Send the practice setup as JSON." }, 400);
  }

  let setup;
  try {
    setup = resolveSetup(body);
  } catch (error) {
    if (error instanceof SetupError) return json({ error: error.message }, 400);
    throw error;
  }

  if (!retellKey()) return json({ error: MISSING_KEY_MESSAGE }, 503);

  const attempt = await takeAttempt(hashIp(clientIp(request)));
  if (!attempt.ok) {
    const error =
      attempt.reason === "global"
        ? "Practice calls are full for this hour. Try again later."
        : `You've started ${CALLS_PER_HOUR} practice calls in the last hour. Try again later.`;
    return json({ error }, 429);
  }

  try {
    const created = await createWebCall(setup);
    const readToken = newReadToken();
    try {
      await saveSession({
        callId: created.callId,
        setterName: setup.setterName,
        difficulty: setup.difficulty,
        archetype: setup.archetype,
        callType: setup.callType,
        readTokenHash: hashReadToken(readToken),
      });
    } catch (error) {
      console.error("session save failed");
    }
    return json({
      call_id: created.callId,
      access_token: created.accessToken,
      read_token: readToken,
      transport: created.transport,
      ice_servers: created.iceServers,
      prospect_name: setup.prospect.name,
      firm_name: setup.prospect.firm,
      market: setup.prospect.market,
      archetype: setup.archetype,
      call_type: setup.callType,
      difficulty: setup.difficulty,
      gatekeeper: setup.gatekeeper,
    });
  } catch (error) {
    if (error instanceof RetellError) {
      if (error.status === 503) await releaseAttempt(attempt.id);
      console.error("create-web-call failed", error.status);
      return json({ error: error.message }, error.status);
    }
    console.error("create-web-call failed");
    return json({ error: "The practice call didn't start. Try again." }, 502);
  }
}
