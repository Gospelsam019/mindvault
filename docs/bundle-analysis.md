# Web Bundle Analysis

## Overview

The MindVault web app uses [rollup-plugin-visualizer](https://github.com/btd/rollup-plugin-visualizer) to produce an interactive treemap of the production bundle. This lets contributors spot dependency bloat before it reaches main.

`web/vite.config.ts` splits the output into named chunks via `build.rollupOptions.output.manualChunks` and enforces a CI budget via `scripts/bundle-budget.mjs`.

---

## Chunk splitting strategy

| Chunk name            | Contents                                                                                              | Load timing                                                             |
| --------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `react-vendor`        | `react`, `react-dom`                                                                                  | Initial (always)                                                        |
| `i18n-vendor`         | `i18next`, `react-i18next`                                                                            | Initial (always)                                                        |
| `index`               | App shell, routing, catalog page, shared hooks                                                        | Initial (always)                                                        |
| `stellar-sdk`         | `@stellar/stellar-sdk` (XDR + Horizon client)                                                         | Deferred — only when receipt verification or on-chain registration runs |
| `stellar-freighter`   | `@stellar/freighter-api`                                                                              | Deferred — only when wallet interaction is triggered                    |
| `x402`                | `@x402/fetch`, `@x402/stellar`                                                                        | Deferred — only when a purchase flow starts                             |
| _(lazy route chunks)_ | `CreatorPage`, `AnalyticsPage`, `PurchasesPage`, `AgentPage`, `LeaderboardPage`, `ResourceDetailPage` | Deferred — React.lazy(), fetched on first navigation                    |

> **Why keep stellar-sdk / x402 deferred?**  
> `@stellar/stellar-sdk` ships ~600 KB of compiled XDR code. A visitor browsing the public catalog never triggers receipt verification or on-chain registration, so they should never download it. `@x402/fetch` + `@x402/stellar` add another ~200 KB. Together these two groups account for more than half the total bundle weight; keeping them out of the initial load is the single most effective page-speed improvement available.

---

## Size budgets

### Per-chunk warning threshold

| Metric                             | Budget                    |
| ---------------------------------- | ------------------------- |
| Individual chunk warning threshold | **800 KB** (uncompressed) |

Vite emits a warning for any chunk that exceeds 800 KB. The CI build (`pnpm --filter @mindvault/web build`) surfaces these warnings in the job log.

### Initial JS gzip budget (CI-enforced)

| Metric                    | Budget     |
| ------------------------- | ---------- |
| Initial JS payload (gzip) | **275 KB** |

The initial payload is the sum of all chunks the browser must fetch before the landing page (CatalogPage) becomes interactive — `react-vendor`, `i18n-vendor`, and `index`. Heavy vendor chunks (stellar-sdk, stellar-freighter, x402) and all lazy route chunks are excluded.

The budget is enforced by `scripts/bundle-budget.mjs` and runs in CI immediately after the build step (see `.github/workflows/pr.yml`, job `test-web`).

---

## Baseline measurements

Run `pnpm --filter @mindvault/web bundle:stats` to generate an up-to-date `web/stats.html` treemap, then run `pnpm --filter @mindvault/web bundle:budget` to check the current figures against the budget.

| Chunk                         | Approx. gzip size | Load timing |
| ----------------------------- | ----------------- | ----------- |
| `react-vendor`                | ~45 KB            | Initial     |
| `i18n-vendor`                 | ~45 KB            | Initial     |
| `index` (app shell + catalog) | ~130 KB           | Initial     |
| **Initial total**             | **~220 KB**       | —           |
| `stellar-sdk`                 | ~210 KB           | Deferred    |
| `stellar-freighter`           | ~30 KB            | Deferred    |
| `x402`                        | ~55 KB            | Deferred    |
| Lazy route chunks (×6)        | ~15–25 KB each    | Deferred    |
| **Full bundle total (gzip)**  | **~560 KB**       | —           |

> Figures are approximate and will shift with dependency upgrades. Always regenerate before quoting them.

---

## Generating a local report

```bash
# From the repo root — builds and opens the visualizer treemap:
pnpm --filter @mindvault/web bundle:stats

# Check the initial JS budget locally (run after the build above):
pnpm --filter @mindvault/web bundle:budget
```

`web/stats.html` is listed in `.gitignore` and is never committed.

---

## CI enforcement

Two independent checks run on every PR (`.github/workflows/pr.yml`, job `test-web`):

1. **Build step** — `pnpm --filter @mindvault/web build`  
   Vite prints a warning when any single chunk exceeds 800 KB (uncompressed). Check the job log for lines like:

   ```
   (!) Some chunks are larger than 800 kB after minification.
   ```

2. **Budget step** — `pnpm --filter @mindvault/web bundle:budget`  
   `scripts/bundle-budget.mjs` computes the gzip size of every initial chunk, prints a delta table, and exits non-zero if the total exceeds 275 KB. The output looks like:
   ```
   INITIAL chunks (loaded on landing page):
     index-BxYz1a2b.js                              131.2 KB  ████████████████
     react-vendor-CdEf3g4h.js                        45.0 KB  █████
     i18n-vendor-IjKl5m6n.js                         44.8 KB  █████

   DEFERRED chunks (fetched on-demand):
     stellar-sdk-OpQr7s8t.js                        210.4 KB
     x402-UvWx9y0z.js                                55.1 KB
     stellar-freighter-AbCd1e2f.js                   29.8 KB
     ...

   ──────────────────────────────────────────────────────────────
     Initial JS total (gzip):       221.0 KB
     Budget:                        275.0 KB
     Usage:                           80.4%
   ──────────────────────────────────────────────────────────────

   ✓  Budget OK — initial JS is 221.0 KB (budget 275.0 KB)
   ```

If the budget step fails, investigate with `bundle:stats`, then either optimise the offending import or update the budget and document the rationale here.

---

## Adjusting the budget

Edit the `INITIAL_JS_BUDGET_BYTES` constant at the top of `scripts/bundle-budget.mjs` and update the table in this document. Keep the git commit message and PR description clear about why the budget moved.
