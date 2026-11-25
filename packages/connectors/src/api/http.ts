/**
 * Read-only HTTP client for platform APIs (catalogue M04.1). It can only send GET requests: v1 never writes to a
 * customer platform, and that is enforced here, not left to each connector.
 * TLS is always verified (Node default); timeouts, retries with exponential back-off, and 429/503 Retry-After.
 */

export interface HttpOptions {
  baseUrl: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  retries?: number;
  /** Override for tests. */
  fetchImpl?: typeof fetch;
  /** Called before each retry wait, for logging. */
  onRetry?(info: { url: string; attempt: number; waitMs: number; status?: number }): void;
  /** Wait function, overridable in tests. */
  sleep?(ms: number): Promise<void>;
}

export class ConnectorHttpError extends Error {
  constructor(readonly status: number, readonly url: string, message: string) { super(message); }
}

const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);

/** Strips credentials and query values from a URL before it reaches a log or an error message. */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    u.username = ""; u.password = "";
    for (const k of [...u.searchParams.keys()]) u.searchParams.set(k, "…");
    return u.toString();
  } catch { return "(invalid url)"; }
}

export class ReadOnlyHttp {
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  /** Every request URL made, for audit and tests (redacted). */
  readonly log: string[] = [];

  constructor(private readonly opts: HttpOptions) {
    if (!/^https:\/\//i.test(opts.baseUrl) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(opts.baseUrl + "/")) {
      throw new Error("Platform API base URL must use https (http only allowed for localhost tests)");
    }
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? (ms => new Promise(r => setTimeout(r, ms)));
  }

  url(path: string, query: Record<string, string | number | undefined> = {}): string {
    const u = new URL(path.replace(/^\//, ""), this.opts.baseUrl.endsWith("/") ? this.opts.baseUrl : this.opts.baseUrl + "/");
    for (const [k, v] of Object.entries(query)) if (v !== undefined) u.searchParams.set(k, String(v));
    return u.toString();
  }

  /** GET and parse JSON. The only verb this client has. */
  async getJson<T>(path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
    const url = this.url(path, query);
    const retries = this.opts.retries ?? 4;
    for (let attempt = 0; ; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs ?? 60000);
      let res: Response | undefined;
      try {
        this.log.push(`GET ${redactUrl(url)}`);
        res = await this.fetchImpl(url, { method: "GET", headers: { accept: "application/json", ...this.opts.headers }, signal: ctrl.signal, redirect: "error" });
      } catch (e) {
        clearTimeout(timer);
        if (attempt >= retries) throw new ConnectorHttpError(0, redactUrl(url), `Network error: ${e instanceof Error ? e.message : String(e)}`);
        const waitMs = 1000 * 2 ** attempt;
        this.opts.onRetry?.({ url: redactUrl(url), attempt: attempt + 1, waitMs });
        await this.sleep(waitMs);
        continue;
      }
      clearTimeout(timer);
      if (res.ok) return (await res.json()) as T;
      if (RETRYABLE.has(res.status) && attempt < retries) {
        const after = Number(res.headers.get("retry-after"));
        const waitMs = Number.isFinite(after) && after > 0 ? Math.min(after, 300) * 1000 : 1000 * 2 ** attempt;
        this.opts.onRetry?.({ url: redactUrl(url), attempt: attempt + 1, waitMs, status: res.status });
        await this.sleep(waitMs);
        continue;
      }
      const hint = res.status === 401 || res.status === 403 ? " (check the connector credentials and that the account is read-only with API access)" : "";
      throw new ConnectorHttpError(res.status, redactUrl(url), `HTTP ${res.status} from ${redactUrl(url)}${hint}`);
    }
  }
}
