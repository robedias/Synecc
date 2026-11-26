/** Thin API client: bearer token on every call, standard error body turned into a readable message. */

export interface ApiErrorBody { error?: { code?: string; message?: string; details?: { message?: string; path?: (string | number)[] }[] } }

export class ApiClient {
  constructor(private readonly token: () => Promise<string | undefined>) {}

  async request<T>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
    const token = await this.token();
    const res = await fetch(`/api/v1${path}`, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (res.status === 204) return undefined as T;
    const data: unknown = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = (data as ApiErrorBody).error;
      const detail = err?.details?.[0];
      const where = detail?.path?.length ? ` (${detail.path.join(".")})` : "";
      throw new Error(detail?.message ? `${detail.message}${where}` : err?.message ?? `Request failed (${res.status})`);
    }
    return data as T;
  }

  /** Raw response (for file downloads); throws the API error message on failure. */
  async raw(path: string, init: { method?: "POST"; body?: unknown } = {}): Promise<Response> {
    const token = await this.token();
    const res = await fetch(`/api/v1${path}`, {
      method: init.method ?? "GET",
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.body === undefined ? {} : { "content-type": "application/json" }) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body)
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as ApiErrorBody;
      throw new Error(data.error?.message ?? `Request failed (${res.status})`);
    }
    return res;
  }

  get = <T>(path: string) => this.request<T>("GET", path);
  post = <T>(path: string, body: unknown) => this.request<T>("POST", path, body);
  put = <T>(path: string, body: unknown) => this.request<T>("PUT", path, body);
  patch = <T>(path: string, body: unknown) => this.request<T>("PATCH", path, body);
  del = (path: string) => this.request<void>("DELETE", path);
}
