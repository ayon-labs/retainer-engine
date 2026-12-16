import { createHash } from "node:crypto";
import { READ_TOKEN_HEADER } from "@/lib/session-token";

export function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

// x-forwarded-for is client-supplied here. The platform address is
// x-vercel-forwarded-for, then x-real-ip. Missing both share one bucket.
export function clientIp(request: Request): string {
  return platformIp(request.headers.get("x-vercel-forwarded-for")) ?? platformIp(request.headers.get("x-real-ip")) ?? "unknown";
}

function platformIp(value: string | null): string | null {
  if (!value) return null;
  const first = value.split(",")[0]?.trim() ?? "";
  if (!first || first.length > 80 || !isIp(first)) return null;
  return first;
}

function isIp(value: string): boolean {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) {
    return value.split(".").every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
  }
  if (!value.includes(":") || value.length > 64) return false;
  if (!/^[0-9a-fA-F:.]+$/.test(value)) return false;
  return value.split("::").length <= 2;
}

export function readSessionToken(request: Request): string {
  const value = request.headers.get(READ_TOKEN_HEADER)?.trim() ?? "";
  if (value.length < 20 || value.length > 128) return "";
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return "";
  return value;
}

export function hashIp(ip: string): string {
  return createHash("sha256").update(`setter-practice-v1:${ip}`).digest("hex");
}

export function rejectCrossSite(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  if (site === null || site === "same-origin" || site === "none") return null;
  return json({ error: "Start practice calls from the Setter Practice page." }, 403);
}

export async function readJson(request: Request): Promise<unknown> {
  const claimed = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(claimed) && claimed > 8000) {
    throw new PayloadError("That request is too large.");
  }
  const text = await request.text();
  if (text.length > 8000) throw new PayloadError("That request is too large.");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new PayloadError("Send the practice setup as JSON.");
  }
}

export class PayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayloadError";
  }
}
