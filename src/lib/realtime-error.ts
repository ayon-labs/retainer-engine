export function realtimeFailureMessage(status: number, body: string): string {
  let code = "";
  let message = "";
  try {
    const parsed = JSON.parse(body) as { error?: { code?: unknown; type?: unknown; message?: unknown } };
    if (typeof parsed.error?.code === "string") code = parsed.error.code;
    else if (typeof parsed.error?.type === "string") code = parsed.error.type;
    if (typeof parsed.error?.message === "string") message = parsed.error.message;
  } catch {
    message = "";
  }
  if (
    code === "insufficient_quota" ||
    code === "credit_balance_exhausted" ||
    /no credits remaining|insufficient_quota|exceeded your current quota/i.test(message)
  ) {
    return "OpenAI has no credits left on this account. Add credits in the OpenAI billing settings, then try the call again.";
  }
  if (status === 401 || status === 403) {
    return "OpenAI rejected the call token. Check the personal OPENAI_API_KEY on the Secrets card.";
  }
  const clean = message.replace(/sk-[A-Za-z0-9_-]+/g, "").replace(/\s+/g, " ").trim().slice(0, 180);
  if (clean && !/bearer|api[_ ]?key/i.test(clean)) return `OpenAI couldn't start the call (${status}). ${clean}`;
  return `OpenAI couldn't start the call (${status}).`;
}
