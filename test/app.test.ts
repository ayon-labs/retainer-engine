import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { rms, TALK_THRESHOLD } from "../src/lib/audio-level.ts";
import { clientIp, hashIp } from "../src/lib/http.ts";
import { difficultyLabel } from "../src/lib/labels.ts";
import { CALL_CAP_MS, CALLS_GLOBAL_PER_HOUR, CALLS_PER_HOUR } from "../src/lib/limits.ts";
import { publicSetterName } from "../src/lib/names.ts";
import { BOTTLENECKS, PROSPECTS } from "../src/lib/prospects.ts";
import { AGENT_ID, CREATE_WEB_CALL_URL, MISSING_KEY_MESSAGE, retellCreateBody } from "../src/lib/retell.ts";
import { scoreFromCustom, turnsFromCall } from "../src/lib/scorecard.ts";
import { resolveSetup } from "../src/lib/setup.ts";

process.env.PGLITE_DATA_DIR = "memory";
delete process.env.DATABASE_URL;
delete process.env.CURSOR_APP_ID;
delete process.env.RETELL_API_KEY;

type CallPost = (request: Request) => Promise<Response>;
type CallGet = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;

let POST: CallPost;
let GET: CallGet;

before(async () => {
  const calls = await import("../src/app/api/calls/route.ts");
  const detail = await import("../src/app/api/calls/[id]/route.ts");
  POST = calls.POST;
  GET = detail.GET;
});

test("difficulty labels match the practice bands", () => {
  assert.equal(difficultyLabel(1), "Warm");
  assert.equal(difficultyLabel(3), "Warm");
  assert.equal(difficultyLabel(4), "Guarded");
  assert.equal(difficultyLabel(6), "Guarded");
  assert.equal(difficultyLabel(7), "Skeptical");
  assert.equal(difficultyLabel(8), "Skeptical");
  assert.equal(difficultyLabel(9), "Brutal");
  assert.equal(difficultyLabel(10), "Brutal");
});

test("practice calls cap at 20 minutes, 10 starts an address, and 60 for the app", () => {
  assert.equal(CALL_CAP_MS, 20 * 60 * 1000);
  assert.equal(CALLS_PER_HOUR, 10);
  assert.equal(CALLS_GLOBAL_PER_HOUR, 60);
});

test("leaderboard names keep the first name and last initial", () => {
  assert.equal(publicSetterName("Amina Cole"), "Amina C.");
  assert.equal(publicSetterName("Mary Jane Watson"), "Mary W.");
  assert.equal(publicSetterName("Amina"), "Amina");
});

test("the rate limit uses the platform address, not a forged forwarding header", () => {
  const forged = new Request("http://localhost/api/calls", {
    headers: {
      "x-forwarded-for": "198.51.100.8, 203.0.113.9",
      "x-real-ip": "198.51.100.8",
      "x-vercel-forwarded-for": "203.0.113.9",
    },
  });
  assert.equal(clientIp(forged), "203.0.113.9");
  assert.equal(hashIp(clientIp(forged)).includes("203.0.113.9"), false);

  const onlyForwarded = new Request("http://localhost/api/calls", {
    headers: { "x-forwarded-for": "198.51.100.8" },
  });
  assert.equal(clientIp(onlyForwarded), "unknown");

  const realOnly = new Request("http://localhost/api/calls", {
    headers: { "x-real-ip": "203.0.113.15" },
  });
  assert.equal(clientIp(realOnly), "203.0.113.15");
});

test("prospects are the fictional list, never a caller-supplied name", () => {
  const setup = resolveSetup(
    {
      setterName: "Amina Cole",
      difficulty: "6",
      archetype: "random",
      callType: "opt_in",
      gatekeeper: "no",
      prospectId: "not-a-real-id",
      prospect_name: "John Morgan",
      firm_name: "Morgan & Morgan",
    },
    () => 0,
  );
  assert.equal(setup.prospect, PROSPECTS[0]);
  assert.equal(setup.archetype, "vendor_hopper");
  assert.equal(setup.formBottleneck, BOTTLENECKS[0]);
  assert.equal(PROSPECTS.some((prospect) => prospect.firm.includes("Morgan")), false);
});

test("a chosen prospect id is the person sent to Retell", () => {
  const setup = resolveSetup(
    {
      setterName: "  Amina   Cole ",
      difficulty: 9,
      archetype: "burned_skeptic",
      callType: "cold",
      gatekeeper: true,
      prospectId: "p07",
    },
    () => 0.99,
  );
  assert.equal(setup.setterName, "Amina Cole");
  assert.equal(setup.difficulty, "9");
  assert.equal(setup.archetype, "burned_skeptic");
  assert.equal(setup.callType, "cold");
  assert.equal(setup.gatekeeper, "yes");
  assert.equal(setup.prospect.id, "p07");
  const body = retellCreateBody(setup);
  assert.equal(body.agent_id, AGENT_ID);
  const variables = body.retell_llm_dynamic_variables;
  for (const value of Object.values(variables)) assert.equal(typeof value, "string");
  assert.equal(variables.prospect_name, "Nico Vale");
  assert.equal(variables.firm_name, "Vale & Ironwood Injury");
  assert.equal(variables.market, "Las Vegas, Nevada");
  assert.equal(variables.gatekeeper, "yes");
  assert.ok(BOTTLENECKS.includes(variables.form_bottleneck as (typeof BOTTLENECKS)[number]));
});

test("setup rejects an empty name and a difficulty outside 1 to 10", () => {
  assert.throws(() => resolveSetup({ setterName: "   ", difficulty: 4 }), /name/i);
  assert.throws(() => resolveSetup({ setterName: "Amina Cole", difficulty: 11 }), /difficulty/i);
  assert.throws(() => resolveSetup({ setterName: "Amina Cole", difficulty: 4, archetype: "morgan" }), /prospect type/i);
});

test("scorecard reads the Retell analysis fields", () => {
  const card = scoreFromCustom({
    booked: true,
    all_decision_makers_confirmed: false,
    frame_score: 8,
    discovery_score: "7",
    objection_handling_score: 6,
    pitch_score: 11,
    booking_tiedown_score: -1,
    tonality_control_score: 8.24,
    overall_score: 7,
    objections_raised: "send me an email",
    biggest_mistake: "Quoted a price.",
    what_to_say_instead: "Thursday at 10 or 2.",
  });
  assert.equal(card.booked, true);
  assert.equal(card.decisionMakersConfirmed, false);
  assert.equal(card.stages.find((stage) => stage.key === "frame_score")?.score, 8);
  assert.equal(card.stages.find((stage) => stage.key === "discovery_score")?.score, 7);
  assert.equal(card.stages.find((stage) => stage.key === "pitch_score")?.score, 10);
  assert.equal(card.stages.find((stage) => stage.key === "booking_tiedown_score")?.score, 0);
  assert.equal(card.stages.find((stage) => stage.key === "tonality_control_score")?.score, 8.2);
  assert.equal(card.overall, 7);
  const turns = turnsFromCall({
    transcript_object: [
      { role: "agent", content: "This is Calder Voss." },
      { role: "user", content: "Hey, this is Amina." },
      { role: "tool_call_invocation", content: "ignore" },
    ],
  });
  assert.deepEqual(turns, [
    { role: "agent", content: "This is Calder Voss." },
    { role: "user", content: "Hey, this is Amina." },
  ]);
});

test("talking level is root mean square", () => {
  assert.equal(rms(new Float32Array([0, 0, 0])), 0);
  assert.ok(Math.abs(rms(new Float32Array([0.1, -0.1])) - 0.1) < 0.0001);
  assert.ok(rms(new Float32Array([0.05])) > TALK_THRESHOLD);
});

test("ip hash is not the raw address", () => {
  const hash = hashIp("203.0.113.9");
  assert.equal(hash.length, 64);
  assert.equal(hash.includes("203.0.113.9"), false);
});

test("the browser never sees the Retell API key or the create URL", () => {
  const client = readFileSync("src/components/practice-console.tsx", "utf8");
  assert.equal(client.includes("RETELL_API_KEY"), false);
  assert.equal(client.includes("api.retellai.com"), false);
  assert.match(client, /new sdk\.RetellWebClient\(\)/);
  assert.match(client, /callId: body\.call_id/);
  assert.match(client, /accessToken: body\.access_token/);
  assert.match(client, /\[READ_TOKEN_HEADER\]: token/);
  assert.equal(client.includes("read_token="), false);
  assert.match(readFileSync("src/lib/session-token.ts", "utf8"), /x-practice-token/);
  assert.match(client, /iceServers = body\.ice_servers/);
  assert.match(client, /transport: body\.transport === "livekit" \? "livekit" : "gateway"/);
});

test("missing API key explains itself and does not call Retell", async () => {
  delete process.env.RETELL_API_KEY;
  let called = false;
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    called = true;
    throw new Error("fetch should not run");
  };
  try {
    const response = await POST(request({ setterName: "Amina Cole", difficulty: 4 }));
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(body.error, MISSING_KEY_MESSAGE);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = original;
  }
});

test("a start call posts the v3 body and returns the join fields", async () => {
  process.env.RETELL_API_KEY = "test-key-not-real";
  const seen: { url?: string; authorization?: string; payload?: Record<string, unknown> } = {};
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    seen.url = String(input);
    const headers = new Headers(init?.headers);
    seen.authorization = headers.get("authorization") ?? "";
    if (init?.body) seen.payload = JSON.parse(String(init.body));
    return Response.json(
      {
        call_id: "call_teststart01",
        access_token: "join-token",
        transport: "gateway",
        ice_servers: [{ urls: "stun:stun.l.google.com:19302", username: "u", credential: "c", extra: "no" }],
        agent_id: "should-not-leak-back",
      },
      { status: 201 },
    );
  };
  try {
    const response = await POST(
      request(
        {
          setterName: "Amina'; drop table call_sessions;--",
          difficulty: 4,
          archetype: "referral_reliant",
          callType: "booked",
          gatekeeper: "no",
          prospectId: "p02",
        },
        "203.0.113.10",
      ),
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(seen.url, CREATE_WEB_CALL_URL);
    assert.equal(seen.authorization, "Bearer test-key-not-real");
    const variables = (seen.payload?.retell_llm_dynamic_variables ?? {}) as Record<string, string>;
    assert.equal(seen.payload?.agent_id, AGENT_ID);
    assert.equal(variables.archetype, "referral_reliant");
    assert.equal(variables.call_type, "booked");
    assert.equal(variables.prospect_name, "Maren Quill");
    assert.equal(typeof variables.form_bottleneck, "string");
    assert.equal(body.call_id, "call_teststart01");
    assert.equal(body.access_token, "join-token");
    assert.equal(typeof body.read_token, "string");
    assert.ok(body.read_token.length >= 20);
    assert.equal(body.transport, "gateway");
    assert.deepEqual(body.ice_servers, [{ urls: "stun:stun.l.google.com:19302", username: "u", credential: "c" }]);
    assert.equal(body.form_bottleneck, undefined);
    assert.equal(JSON.stringify(body).includes("test-key-not-real"), false);
    assert.equal(body.setter_name, undefined);

    const detail = await GET(scoreRequest("call_teststart01", body.read_token), {
      params: Promise.resolve({ id: "call_teststart01" }),
    });
    assert.equal(detail.status, 200);
    const pending = await detail.json();
    assert.equal(pending.ready, false);

    const hidden = await GET(new Request("http://localhost/api/calls/call_teststart01"), {
      params: Promise.resolve({ id: "call_teststart01" }),
    });
    assert.equal(hidden.status, 404);
    assert.equal((await hidden.json()).scorecard, undefined);

    const unknown = await GET(scoreRequest("call_notours0001", body.read_token), {
      params: Promise.resolve({ id: "call_notours0001" }),
    });
    assert.equal(unknown.status, 404);
  } finally {
    globalThis.fetch = original;
    delete process.env.RETELL_API_KEY;
  }
});

test("scoring stores the scorecard and the eleventh call in an hour is refused", async () => {
  process.env.RETELL_API_KEY = "test-key-not-real";
  const original = globalThis.fetch;
  let creates = 0;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("create-web-call")) {
      creates += 1;
      return Response.json(
        {
          call_id: `call_rate${String(creates).padStart(5, "0")}x`,
          access_token: "join-token",
          transport: "gateway",
          ice_servers: [],
        },
        { status: 201 },
      );
    }
    if (url.includes("/v2/get-call/")) {
      return Response.json({
        call_status: "ended",
        transcript: "Agent: This is Maren Quill.\nUser: It's Amina.",
        transcript_object: [
          { role: "agent", content: "This is Maren Quill." },
          { role: "user", content: "It's Amina." },
        ],
        call_analysis: {
          custom_analysis_data: {
            booked: true,
            all_decision_makers_confirmed: true,
            frame_score: 8,
            discovery_score: 7,
            objection_handling_score: 6,
            pitch_score: 7,
            booking_tiedown_score: 5,
            tonality_control_score: 8,
            overall_score: 7,
            objections_raised: "send me an email",
            biggest_mistake: "Moved on when they asked the price.",
            what_to_say_instead: "That's what the strategy call maps out.",
          },
        },
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    const ip = "203.0.113.44";
    let firstToken = "";
    for (let i = 0; i < 10; i += 1) {
      const response = await POST(
        request({ setterName: "Amina Cole", difficulty: 5, archetype: "random", prospectId: "p01" }, ip),
      );
      assert.equal(response.status, 200, `call ${i + 1}`);
      if (i === 0) firstToken = ((await response.json()) as { read_token: string }).read_token;
    }
    const blocked = await POST(
      request({ setterName: "Amina Cole", difficulty: 5, archetype: "random", prospectId: "p01" }, ip),
    );
    assert.equal(blocked.status, 429);
    assert.match((await blocked.json()).error, /10 practice calls/);
    assert.equal(creates, 10);

    const cross = await POST(
      new Request("http://localhost/api/calls", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "sec-fetch-site": "cross-site",
          origin: "https://evil.example",
        },
        body: JSON.stringify({ setterName: "Amina Cole", difficulty: 5 }),
      }),
    );
    assert.equal(cross.status, 403);

    const first = await GET(scoreRequest("call_rate00001x", firstToken), {
      params: Promise.resolve({ id: "call_rate00001x" }),
    });
    const scored = await first.json();
    assert.equal(scored.ready, true);
    assert.equal(scored.scorecard.overall, 7);
    assert.equal(scored.scorecard.booked, true);
    assert.equal(scored.scorecard.decisionMakersConfirmed, true);
    assert.equal(scored.transcript[0].content, "This is Maren Quill.");
    assert.equal(JSON.stringify(scored).includes("test-key-not-real"), false);

    const again = await GET(scoreRequest("call_rate00001x", firstToken), {
      params: Promise.resolve({ id: "call_rate00001x" }),
    });
    assert.equal((await again.json()).ready, true);

    const stolen = await GET(scoreRequest("call_rate00001x", "not-the-session-token-value"), {
      params: Promise.resolve({ id: "call_rate00001x" }),
    });
    assert.equal(stolen.status, 404);
    const stolenBody = await stolen.json();
    assert.equal(stolenBody.transcript, undefined);
    assert.equal(stolenBody.scorecard, undefined);

    const { leaderboard } = await import("../src/lib/sessions.ts");
    const board = await leaderboard();
    const amina = board.setters.find((setter) => setter.setterName === "Amina C.");
    assert.ok(amina);
    assert.equal(amina.average, 7);
    assert.ok(amina.bookedCalls >= 1);
    assert.equal(JSON.stringify(board).includes("Cole"), false);
    assert.equal(board.recent.some((row) => row.setterName === "Amina Cole"), false);
    assert.equal(board.recent.some((row) => "callId" in row), false);
  } finally {
    globalThis.fetch = original;
    delete process.env.RETELL_API_KEY;
  }
});

test("a forged forwarding header cannot open a new hourly allowance", async () => {
  process.env.RETELL_API_KEY = "test-key-not-real";
  const original = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (!url.includes("create-web-call")) throw new Error(`unexpected fetch ${url}`);
    n += 1;
    return Response.json(
      {
        call_id: `call_forge${String(n).padStart(6, "0")}`,
        access_token: "join-token",
        transport: "gateway",
        ice_servers: [],
      },
      { status: 201 },
    );
  };
  try {
    for (let i = 0; i < 10; i += 1) {
      const response = await POST(
        forgedRequest({ setterName: "Amina Cole", difficulty: 4 }, `198.51.100.${i + 1}`),
      );
      assert.equal(response.status, 200, `forged ${i + 1}`);
    }
    const blocked = await POST(forgedRequest({ setterName: "Amina Cole", difficulty: 4 }, "198.51.100.250"));
    assert.equal(blocked.status, 429);
    assert.match((await blocked.json()).error, /10 practice calls/);
    assert.equal(n, 10);
  } finally {
    globalThis.fetch = original;
    delete process.env.RETELL_API_KEY;
  }
});

test("a fresh address still stops at the global hourly cap", async () => {
  process.env.RETELL_API_KEY = "test-key-not-real";
  const original = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (!url.includes("create-web-call")) throw new Error(`unexpected fetch ${url}`);
    n += 1;
    return Response.json(
      {
        call_id: `call_globl${String(n).padStart(6, "0")}`,
        access_token: "join-token",
        transport: "gateway",
        ice_servers: [],
      },
      { status: 201 },
    );
  };
  try {
    const { sql } = await import("../src/lib/db.ts");
    const existing = await sql<{ n: number | string }>(
      `select count(*)::int as n from call_attempts where created_at > now() - interval '1 hour'`,
    );
    const room = CALLS_GLOBAL_PER_HOUR - Number(existing[0]?.n ?? 0);
    assert.ok(room > 0);
    assert.ok(room < CALLS_GLOBAL_PER_HOUR);
    for (let i = 0; i < room; i += 1) {
      const ip = `192.0.2.${(i % 200) + 1}`;
      const response = await POST(request({ setterName: "Amina Cole", difficulty: 4 }, ip));
      assert.equal(response.status, 200, `global ${i + 1}`);
    }
    const blocked = await POST(request({ setterName: "Amina Cole", difficulty: 4 }, "203.0.113.199"));
    assert.equal(blocked.status, 429);
    assert.match((await blocked.json()).error, /full for this hour/);
    assert.equal(n, room);
  } finally {
    globalThis.fetch = original;
    delete process.env.RETELL_API_KEY;
  }
});

function request(body: unknown, ip = "203.0.113.20") {
  spoofN += 1;
  const spoof = `10.1.1.${(spoofN % 200) + 1}`;
  return new Request("http://localhost/api/calls", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-vercel-forwarded-for": ip,
      "x-real-ip": spoof,
      "x-forwarded-for": `${spoof}, ${ip}`,
    },
    body: JSON.stringify(body),
  });
}

function forgedRequest(body: unknown, forwarded: string) {
  return new Request("http://localhost/api/calls", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": forwarded,
    },
    body: JSON.stringify(body),
  });
}

function scoreRequest(id: string, token: string) {
  return new Request(`http://localhost/api/calls/${id}`, {
    headers: { "x-practice-token": token },
  });
}

let spoofN = 0;
