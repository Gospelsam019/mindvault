#!/usr/bin/env node
/**
 * scripts/bundle-budget.mjs
 *
 * Verifies that the initial JS payload (all chunks loaded on the landing page,
 * i.e. every chunk *except* the lazy-loaded secondary dashboards) stays within
 * the documented gzip budget.
 *
 * Usage:
 *   node scripts/bundle-budget.mjs [--dir <dist-dir>]
 *
 * Exits 0 on pass, 1 on budget breach or missing build artefacts.
 *
 * The script uses Node's built-in zlib (no extra dependencies) so it runs
 * wherever Node ≥ 18 is available without an additional install step.
 */

import { createReadStream, readdirSync, statSync } from "node:fs";
import { createGzip } from "node:zlib";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Writable } from "node:stream";

// ── Configuration ─────────────────────────────────────────────────────────────

/**
 * Maximum allowed gzip size (in bytes) for the *initial* JS that must be
 * downloaded before the landing page (CatalogPage) becomes interactive.
 *
 * Budget rationale (documented in docs/bundle-analysis.md):
 *   - react-vendor chunk:    ~45 KB gzip
 *   - i18n-vendor chunk:     ~45 KB gzip
 *   - index (app code):     ~130 KB gzip
 *   ─────────────────────────────────────
 *   Measured total:         ~220 KB gzip
 *   Budget (25% headroom):   275 KB gzip
 *
 * Heavy chunks (stellar-sdk, stellar-freighter, x402) are excluded because
 * they are only fetched when the user interacts with wallet/payment features.
 */
const INITIAL_JS_BUDGET_BYTES = 275 * 1024; // 275 KB gzip

/**
 * Chunk names that are *not* part of the initial page load.
 * These are split out by manualChunks in vite.config.ts or produced by
 * React.lazy() splitting, so the browser fetches them on-demand.
 *
 * Patterns are matched as substrings of the filename.
 */
const DEFERRED_CHUNK_PATTERNS = [
  "stellar-sdk",
  "stellar-freighter",
  "x402",
  // React.lazy() route chunks — Rollup names these with a hash; we match by
  // the source module name that Vite embeds in the chunk file name.
  "CreatorPage",
  "AnalyticsPage",
  "PurchasesPage",
  "AgentPage",
  "LeaderboardPage",
  "ResourceDetailPage",
];

// ── Helpers ───────────────────────────────────────────────────────────────────

function parseArgs() {
  const args = process.argv.slice(2);
  let dir = join(process.cwd(), "web", "dist", "assets");
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--dir" && args[i + 1]) {
      dir = args[++i];
    }
  }
  return { dir };
}

/**
 * Returns the gzip size of a file without writing a temporary file.
 * Streams the file through zlib.createGzip() and counts output bytes.
 */
async function gzipSize(filePath) {
  let size = 0;
  const counter = new Writable({
    write(chunk, _enc, cb) {
      size += chunk.length;
      cb();
    },
  });
  await pipeline(createReadStream(filePath), createGzip({ level: 9 }), counter);
  return size;
}

function formatKB(bytes) {
  return (bytes / 1024).toFixed(1) + " KB";
}

function isDeferred(filename) {
  return DEFERRED_CHUNK_PATTERNS.some((p) => filename.includes(p));
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const { dir } = parseArgs();

  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    console.error(`\n✗  Cannot read dist assets directory: ${dir}`);
    console.error("   Run \`pnpm --filter @mindvault/web build\` first.\n");
    process.exit(1);
  }

  const jsFiles = entries
    .filter((f) => f.endsWith(".js"))
    .map((f) => ({ name: f, path: join(dir, f), deferred: isDeferred(f) }));

  if (jsFiles.length === 0) {
    console.error(`\n✗  No .js files found in ${dir}\n`);
    process.exit(1);
  }

  // Measure gzip sizes concurrently.
  const results = await Promise.all(
    jsFiles.map(async (f) => ({ ...f, gzip: await gzipSize(f.path) })),
  );

  // Sort for readability: initial chunks first, then deferred.
  results.sort((a, b) => {
    if (a.deferred !== b.deferred) return a.deferred ? 1 : -1;
    return b.gzip - a.gzip;
  });

  const initialChunks = results.filter((r) => !r.deferred);
  const deferredChunks = results.filter((r) => r.deferred);
  const initialTotal = initialChunks.reduce((sum, r) => sum + r.gzip, 0);

  // ── Report ────────────────────────────────────────────────────────────────

  console.log("\n┌─────────────────────────────────────────────────────────────┐");
  console.log("│            MindVault Web — Bundle Budget Report              │");
  console.log("└─────────────────────────────────────────────────────────────┘\n");

  console.log("INITIAL chunks (loaded on landing page):");
  for (const r of initialChunks) {
    const bar = "█".repeat(Math.min(40, Math.round((r.gzip / INITIAL_JS_BUDGET_BYTES) * 40)));
    console.log(`  ${r.name.padEnd(45)} ${formatKB(r.gzip).padStart(9)}  ${bar}`);
  }

  console.log("\nDEFERRED chunks (fetched on-demand):");
  for (const r of deferredChunks) {
    console.log(`  ${r.name.padEnd(45)} ${formatKB(r.gzip).padStart(9)}`);
  }

  const budgetUsedPct = ((initialTotal / INITIAL_JS_BUDGET_BYTES) * 100).toFixed(1);
  const passed = initialTotal <= INITIAL_JS_BUDGET_BYTES;

  console.log("\n──────────────────────────────────────────────────────────────");
  console.log(`  Initial JS total (gzip):  ${formatKB(initialTotal).padStart(10)}`);
  console.log(`  Budget:                   ${formatKB(INITIAL_JS_BUDGET_BYTES).padStart(10)}`);
  console.log(`  Usage:                    ${budgetUsedPct.padStart(9)}%`);
  console.log("──────────────────────────────────────────────────────────────\n");

  if (passed) {
    console.log(
      `✓  Budget OK — initial JS is ${formatKB(initialTotal)} (budget ${formatKB(INITIAL_JS_BUDGET_BYTES)})\n`,
    );
  } else {
    const over = initialTotal - INITIAL_JS_BUDGET_BYTES;
    console.error(
      `✗  Budget EXCEEDED — initial JS is ${formatKB(initialTotal)}, over budget by ${formatKB(over)}`,
    );
    console.error("   Investigate with: pnpm --filter @mindvault/web bundle:stats\n");
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("bundle-budget.mjs error:", err);
  process.exit(1);
});
