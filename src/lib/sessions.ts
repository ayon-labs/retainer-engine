import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "@/lib/db";
import { CALLS_GLOBAL_PER_HOUR, CALLS_PER_HOUR } from "@/lib/limits";
import { publicSetterName } from "@/lib/names";
import type { Scorecard, Turn } from "@/lib/scorecard";

export function newReadToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashReadToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function readTokenMatches(storedHash: string | null | undefined, token: string): boolean {
  if (!storedHash || !token) return false;
  const actual = Buffer.from(hashReadToken(token), "utf8");
  const expected = Buffer.from(storedHash, "utf8");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export async function takeAttempt(
  ipHash: string,
): Promise<{ ok: true; id: string } | { ok: false; reason: "ip" | "global" }> {
  await sql(`delete from call_attempts where created_at < now() - interval '2 hours'`);
  const id = crypto.randomUUID();
  await sql(`insert into call_attempts (id, ip_hash) values ($1, $2)`, [id, ipHash]);
  const rows = await sql<{ ip_n: number | string; all_n: number | string }>(
    `select
       count(*) filter (where ip_hash = $1)::int as ip_n,
       count(*)::int as all_n
     from call_attempts
     where created_at > now() - interval '1 hour'`,
    [ipHash],
  );
  const ipCount = Number(rows[0]?.ip_n ?? 0);
  const allCount = Number(rows[0]?.all_n ?? 0);
  if (ipCount > CALLS_PER_HOUR || allCount > CALLS_GLOBAL_PER_HOUR) {
    await sql(`delete from call_attempts where id = $1`, [id]);
    return { ok: false, reason: ipCount > CALLS_PER_HOUR ? "ip" : "global" };
  }
  return { ok: true, id };
}

export async function releaseAttempt(id: string): Promise<void> {
  await sql(`delete from call_attempts where id = $1`, [id]);
}

export async function saveSession(input: {
  callId: string;
  setterName: string;
  difficulty: string;
  archetype: string;
  callType: string;
  readTokenHash: string;
}): Promise<void> {
  await sql(
    `insert into call_sessions (call_id, setter_name, difficulty, archetype, call_type, read_token_hash)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (call_id) do nothing`,
    [input.callId, input.setterName, input.difficulty, input.archetype, input.callType, input.readTokenHash],
  );
}

type SessionRow = {
  call_id: string;
  analysis: unknown;
  transcript: string | null;
  read_token_hash: string | null;
};

export async function getSession(callId: string): Promise<SessionRow | null> {
  const rows = await sql<SessionRow>(
    `select call_id, analysis, transcript, read_token_hash from call_sessions where call_id = $1`,
    [callId],
  );
  return rows[0] ?? null;
}

export async function claimScore(callId: string): Promise<boolean> {
  const rows = await sql<{ call_id: string }>(
    `update call_sessions
     set analysis = '{"pending":true}'::jsonb
     where call_id = $1 and analysis is null
     returning call_id`,
    [callId],
  );
  return rows.length > 0;
}

export async function releaseScoreClaim(callId: string): Promise<void> {
  await sql(
    `update call_sessions
     set analysis = null
     where call_id = $1 and analysis->>'pending' = 'true'`,
    [callId],
  );
}

export async function saveScore(input: {
  callId: string;
  scorecard: Scorecard;
  turns: Turn[];
  transcript: string;
}): Promise<void> {
  await sql(
    `update call_sessions
     set overall_score = $2, booked = $3, analysis = $4::jsonb, transcript = $5
     where call_id = $1`,
    [
      input.callId,
      input.scorecard.overall,
      input.scorecard.booked,
      JSON.stringify({ scorecard: input.scorecard, turns: input.turns }),
      input.transcript.slice(0, 80_000),
    ],
  );
}

export type SetterSummary = {
  setterName: string;
  average: number | null;
  scoredCalls: number;
  bookedCalls: number;
  calls: number;
};

export type RecentSession = {
  setterName: string;
  difficulty: string;
  archetype: string;
  callType: string;
  overall: number | null;
  booked: boolean | null;
  createdAt: string;
};

export async function leaderboard(): Promise<{ setters: SetterSummary[]; recent: RecentSession[] }> {
  const setters = await sql<{
    setter_name: string;
    average_score: number | null;
    scored_calls: number | string;
    booked_calls: number | string;
    calls: number | string;
  }>(
    `select
       (array_agg(setter_name order by created_at desc))[1] as setter_name,
       avg(overall_score) as average_score,
       count(overall_score)::int as scored_calls,
       count(*) filter (where booked is true)::int as booked_calls,
       count(*)::int as calls
     from call_sessions
     group by lower(setter_name)
     order by avg(overall_score) desc nulls last, count(overall_score) desc, min(setter_name) asc`,
  );
  const recent = await sql<{
    setter_name: string;
    difficulty: string;
    archetype: string;
    call_type: string;
    overall_score: number | null;
    booked: boolean | null;
    created_at: Date | string;
  }>(
    `select setter_name, difficulty, archetype, call_type, overall_score, booked, created_at
     from call_sessions
     order by created_at desc
     limit 40`,
  );
  return {
    setters: setters.map((row) => ({
      setterName: publicSetterName(row.setter_name),
      average: row.average_score == null ? null : Math.round(Number(row.average_score) * 10) / 10,
      scoredCalls: Number(row.scored_calls),
      bookedCalls: Number(row.booked_calls),
      calls: Number(row.calls),
    })),
    recent: recent.map((row) => ({
      setterName: publicSetterName(row.setter_name),
      difficulty: row.difficulty,
      archetype: row.archetype,
      callType: row.call_type,
      overall: row.overall_score == null ? null : Number(row.overall_score),
      booked: row.booked,
      createdAt: toIso(row.created_at),
    })),
  };
}

function toIso(value: Date | string): string {
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}
