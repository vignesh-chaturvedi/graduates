// Minimal CoinGecko Pro API client. The key travels only in the request header and never
// appears in URLs, logs or errors. Usage is counted in memory and flushed to D1 by the caller.

const BASE = 'https://pro-api.coingecko.com/api/v3';

export class CgError extends Error {
  constructor(
    readonly status: number,
    readonly endpoint: string,
    readonly body: string,
  ) {
    super(`CoinGecko ${endpoint} failed with HTTP ${status}: ${body.slice(0, 200)}`);
  }

  /** Error 10005: the endpoint is outside the key's plan. */
  get planRestricted(): boolean {
    return this.body.includes('10005');
  }
}

export class CoinGecko {
  private readonly used = new Map<string, { calls: number; credits: number }>();

  constructor(private readonly key: string) {}

  /** Each successful REST call costs 1 credit; failed calls cost none. */
  async get(endpoint: string, path: string, params: Record<string, string> = {}): Promise<unknown> {
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await fetch(url.toString(), {
      headers: { accept: 'application/json', 'x-cg-pro-api-key': this.key },
    });
    if (!res.ok) throw new CgError(res.status, endpoint, await res.text());
    this.count(endpoint, 1);
    return res.json();
  }

  count(endpoint: string, credits: number): void {
    const u = this.used.get(endpoint) ?? { calls: 0, credits: 0 };
    u.calls += 1;
    u.credits += credits;
    this.used.set(endpoint, u);
  }

  /** Returns and clears the usage counted since the last drain. */
  drain(): [string, { calls: number; credits: number }][] {
    const out = [...this.used.entries()];
    this.used.clear();
    return out;
  }
}
