const BASE_URL = "https://open-bus-stride-api.hasadna.org.il";

let lastRequestTime = 0;
const MIN_INTERVAL_MS = 1000; // 1 request per second

/** Default per-request timeout. Some Stride queries (SIRI joins) take 10-20s. */
const DEFAULT_TIMEOUT_MS = 60_000;

async function rateLimit(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastRequestTime;
  const waitMs = MIN_INTERVAL_MS - elapsed;
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  lastRequestTime = Date.now();
}

export interface ApiError {
  status: number;
  statusText: string;
  body: string;
}

export function isApiError(err: unknown): err is ApiError {
  return typeof err === "object" && err !== null && "status" in err && "body" in err;
}

/**
 * Reduce a Stride error body to its human-readable part. Stride returns
 * FastAPI validation errors as {"detail":[{loc,msg}]} and server errors as
 * {"message": "...", "traceback": [...]}. The traceback is dropped.
 */
export function summarizeErrorBody(body: string): string {
  try {
    const parsed = JSON.parse(body) as {
      message?: unknown;
      detail?: unknown;
    };
    if (Array.isArray(parsed.detail)) {
      return parsed.detail
        .map((d: { loc?: unknown[]; msg?: unknown }) => {
          const loc = Array.isArray(d.loc) ? d.loc.slice(1).join(".") : "";
          return loc ? `${loc}: ${String(d.msg)}` : String(d.msg);
        })
        .join("; ");
    }
    if (typeof parsed.detail === "string") return parsed.detail;
    if (typeof parsed.message === "string") {
      const msg = parsed.message;
      if (/statement timeout|QueryCanceled/i.test(msg)) {
        return "the Stride database timed out on this query (narrow the time window or add filters)";
      }
      // SQLAlchemy messages embed the full SQL; keep only the first line.
      return msg.split("\n")[0].slice(0, 300);
    }
  } catch {
    // not JSON
  }
  return body.slice(0, 300);
}

export async function fetchApi(
  path: string,
  params: Record<string, string | number | boolean | undefined>,
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<unknown> {
  await rateLimit();

  const url = new URL(path, BASE_URL);

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const response = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "(no body)");
    const error: ApiError = {
      status: response.status,
      statusText: response.statusText,
      body,
    };
    throw error;
  }

  return response.json();
}
