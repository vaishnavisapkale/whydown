// The only place where WhyDown talks to a monitoring tool (the LLM is in llm/).
// It can only send GET requests (read-only), and each one has a time limit.
const TIMEOUT_MS = 10_000;

export async function getJson(
  baseUrl: string,
  path: string,
  params: Record<string, string>,
  timeoutMs = TIMEOUT_MS,
): Promise<unknown> {
  // The base URL may have its own path, such as https://example.com/prometheus/
  const url = new URL(baseUrl.replace(/\/+$/, "") + path);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

  let status: number;
  let text: string;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    status = response.status;
    text = await response.text();
  } catch (err) {
    throw new Error(explainNetworkError(err, timeoutMs), { cause: err });
  }

  if (status < 200 || status > 299) {
    throw new Error(`answered with status ${status}: ${text.trim().slice(0, 200)}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error("the answer is not JSON, is this the right URL?", { cause: err });
  }
}

// fetch only says "fetch failed". The useful reason is hidden in err.cause.
export function explainNetworkError(err: unknown, timeoutMs: number): string {
  if (!(err instanceof Error)) return String(err);
  if (err.name === "TimeoutError") return `no answer within ${timeoutMs / 1000} s`;
  const cause = err.cause as { code?: string; message?: string } | undefined;
  if (cause?.code === "ECONNREFUSED") return "connection refused, is it running?";
  if (cause?.code === "ENOTFOUND") return "host name not found, check the URL";
  return cause?.message || err.message;
}

// All three tools accept times as whole seconds since 1970.
export function toSeconds(date: Date): string {
  return String(Math.floor(date.getTime() / 1000));
}
