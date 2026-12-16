import { createHash } from "node:crypto";

export function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim() ?? "";
    if (first) return first.slice(0, 80);
  }
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 80);
  return "unknown";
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
