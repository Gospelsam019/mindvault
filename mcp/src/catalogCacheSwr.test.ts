import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  recordCatalogSnapshot,
  getCatalogSnapshot,
  readCatalogWithRevalidation,
  configureCatalogCache,
  resolveCatalogCacheConfig,
  CATALOG_CACHE_ENV_VARS,
  _clearCatalogCache,
} from "./catalogCache.js";
import type { RetryPolicy } from "./retry.js";

const NO_RETRY: RetryPolicy = { attempts: 1, baseDelayMs: 0, maxDelayMs: 0 };

beforeEach(() => {
  _clearCatalogCache();
});

describe("catalogCache stale-while-revalidate (#435)", () => {
  it("serves fresh entries within softTtlMs without triggering an HTTP request", async () => {
    const t0 = 1_000_000;
    recordCatalogSnapshot([{ id: "r1", price: "1.00" }], "scope-a", t0);
    const fetcher = vi.fn().mockResolvedValue({ ok: true, status: 200, data: [{ id: "r2" }] });

    const res = await readCatalogWithRevalidation({
      fetcher,
      scope: "scope-a",
      policy: NO_RETRY,
      softTtlMs: 10_000,
      hardTtlMs: 60_000,
      now: () => t0 + 5_000,
    });

    expect(res.cacheStatus).toBe("fresh");
    expect(res.resources).toEqual([{ id: "r1", price: "1.00" }]);
    expect(res.backgroundRefresh).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("serves soft-stale entries immediately with stale_revalidating and coalesces single-flight refresh", async () => {
    const t0 = 1_000_000;
    recordCatalogSnapshot([{ id: "r1", price: "1.00" }], "scope-swr", t0);

    let resolveFetch!: (value: { ok: true; status: 200; data: unknown[] }) => void;
    const fetcher = vi.fn(
      () =>
        new Promise<{ ok: true; status: 200; data: unknown[] }>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const read1 = await readCatalogWithRevalidation({
      fetcher,
      scope: "scope-swr",
      policy: NO_RETRY,
      softTtlMs: 10_000,
      hardTtlMs: 60_000,
      now: () => t0 + 20_000,
    });

    const read2 = await readCatalogWithRevalidation({
      fetcher,
      scope: "scope-swr",
      policy: NO_RETRY,
      softTtlMs: 10_000,
      hardTtlMs: 60_000,
      now: () => t0 + 20_500,
    });

    expect(read1.cacheStatus).toBe("stale_revalidating");
    expect(read1.resources).toEqual([{ id: "r1", price: "1.00" }]);
    expect(read2.cacheStatus).toBe("stale_revalidating");
    expect(read2.resources).toEqual([{ id: "r1", price: "1.00" }]);
    // Single-flight coalescing: only one HTTP request was issued.
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(read1.backgroundRefresh).toBe(read2.backgroundRefresh);

    resolveFetch({ ok: true, status: 200, data: [{ id: "r1", price: "2.00" }] });
    const bgResult = await read1.backgroundRefresh;
    expect(bgResult?.revalidated).toBe(true);

    const updated = getCatalogSnapshot(t0 + 21_000, "scope-swr");
    expect(updated?.resources).toEqual([{ id: "r1", price: "2.00" }]);
  });

  it("blocks for fresh data when hardTtlMs has elapsed", async () => {
    const t0 = 1_000_000;
    recordCatalogSnapshot([{ id: "stale" }], "scope-hard", t0);
    const fetcher = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, data: [{ id: "fresh" }] });

    const res = await readCatalogWithRevalidation({
      fetcher,
      scope: "scope-hard",
      policy: NO_RETRY,
      softTtlMs: 10_000,
      hardTtlMs: 60_000,
      now: () => t0 + 90_000,
    });

    expect(res.cacheStatus).toBe("revalidated");
    expect(res.resources).toEqual([{ id: "fresh" }]);
    expect(res.backgroundRefresh).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("bypasses stale serving when bypassCache or isPaidPreflight is true", async () => {
    const t0 = 1_000_000;
    recordCatalogSnapshot([{ id: "cached", price: "1.00" }], "scope-paid", t0);
    const fetcher = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, data: [{ id: "cached", price: "3.00" }] });

    const paidRes = await readCatalogWithRevalidation({
      fetcher,
      scope: "scope-paid",
      policy: NO_RETRY,
      softTtlMs: 60_000,
      hardTtlMs: 120_000,
      isPaidPreflight: true,
      now: () => t0 + 1_000,
    });
    expect(paidRes.cacheStatus).toBe("revalidated");
    expect(paidRes.resources).toEqual([{ id: "cached", price: "3.00" }]);

    const bypassRes = await readCatalogWithRevalidation({
      fetcher,
      scope: "scope-paid",
      policy: NO_RETRY,
      softTtlMs: 60_000,
      hardTtlMs: 120_000,
      bypassCache: true,
      now: () => t0 + 1_500,
    });
    expect(bypassRes.cacheStatus).toBe("revalidated");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("resolves softTtlMs and hardTtlMs from environment variables", () => {
    const cfg = resolveCatalogCacheConfig({
      [CATALOG_CACHE_ENV_VARS.softTtlMs]: "15000",
      [CATALOG_CACHE_ENV_VARS.hardTtlMs]: "45000",
    });
    expect(cfg.softTtlMs).toBe(15_000);
    expect(cfg.hardTtlMs).toBe(45_000);
    configureCatalogCache(cfg);
  });
});
