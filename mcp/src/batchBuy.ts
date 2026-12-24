/**
 * Idempotent batch-buy orchestration with partial-failure checkpointing (#439).
 *
 * Implements the core orchestration for `mindvault_buy_batch`:
 * 1. Validates batch size (1..10 resource IDs) and `maxTotalUsdc` budget cap.
 * 2. Preflights all items (listing status, on-chain price sum <= `maxTotalUsdc`,
 *    and spend-policy check) before executing any x402 payment.
 * 3. Derives deterministic per-item idempotency keys from `batchId` so retrying
 *    an interrupted batch reuses completed receipts and only pays for remaining items.
 */

import { createHash } from "node:crypto";

export const MAX_BATCH_BUY_ITEMS = 10;

export interface BatchBuyRequest {
  resourceIds: string[];
  maxTotalUsdc: number;
  batchId?: string;
  stopOnError?: boolean;
  dryRun?: boolean;
}

export interface BatchBuyPreflightItem {
  resourceId: string;
  listed: boolean;
  priceUsdc: number;
  title?: string;
}

export interface BatchBuyPurchaseOutput {
  txHash: string;
  receiptId?: string;
  content?: unknown;
}

export type BatchBuyItemStatus = "completed" | "failed" | "skipped" | "dry_run";

export interface BatchBuyItemResult {
  resourceId: string;
  idempotencyKey: string;
  priceUsdc: number;
  status: BatchBuyItemStatus;
  reusedCheckpoint: boolean;
  txHash?: string;
  receiptId?: string;
  error?: string;
}

export type BatchBuyOverallStatus =
  | "completed"
  | "partial_failure"
  | "failed"
  | "dry_run"
  | "budget_exceeded"
  | "policy_rejected"
  | "preflight_failed";

export interface BatchBuySummary {
  batchId: string;
  status: BatchBuyOverallStatus;
  maxTotalUsdc: number;
  totalPreflightUsdc: number;
  totalPaidUsdc: number;
  completedCount: number;
  reusedCount: number;
  failedCount: number;
  skippedCount: number;
  reason?: string;
  items: BatchBuyItemResult[];
}

export interface BatchBuyDependencies {
  preflightItem: (resourceId: string) => Promise<BatchBuyPreflightItem>;
  checkSpendPolicy?: (
    totalUsdc: number,
    itemPricesUsdc: number[],
  ) => { allowed: boolean; reason?: string };
  executePurchase: (input: {
    resourceId: string;
    idempotencyKey: string;
    priceUsdc: number;
  }) => Promise<BatchBuyPurchaseOutput>;
  checkpointStore?: Map<string, BatchBuyItemResult>;
}

const defaultCheckpointStore = new Map<string, BatchBuyItemResult>();

/**
 * Derive a deterministic idempotency key for a `(batchId, resourceId)` pair.
 */
export function deriveBatchItemIdempotencyKey(batchId: string, resourceId: string): string {
  const digest = createHash("sha256")
    .update(`mindvault:buy_batch:v1:${batchId}:${resourceId}`)
    .digest("hex")
    .slice(0, 32);
  return `mvbatch_${digest}`;
}

/**
 * Execute an idempotent batch purchase with upfront preflight and checkpointing.
 */
export async function executeBatchBuy(
  req: BatchBuyRequest,
  deps: BatchBuyDependencies,
): Promise<BatchBuySummary> {
  if (!Array.isArray(req.resourceIds) || req.resourceIds.length === 0) {
    throw new Error("mindvault_buy_batch requires at least 1 resourceId.");
  }
  if (req.resourceIds.length > MAX_BATCH_BUY_ITEMS) {
    throw new Error(
      `mindvault_buy_batch accepts at most ${MAX_BATCH_BUY_ITEMS} resourceIds (received ${req.resourceIds.length}).`,
    );
  }
  if (!Number.isFinite(req.maxTotalUsdc) || req.maxTotalUsdc <= 0) {
    throw new Error("mindvault_buy_batch requires a positive maxTotalUsdc cap.");
  }

  const batchId =
    req.batchId?.trim() ||
    `batch_${createHash("sha256")
      .update(`${Date.now()}:${req.resourceIds.join(",")}`)
      .digest("hex")
      .slice(0, 16)}`;
  const stopOnError = req.stopOnError ?? true;
  const store = deps.checkpointStore ?? defaultCheckpointStore;

  // 1. Preflight every item before executing any payment.
  const preflights: BatchBuyPreflightItem[] = [];
  for (const resourceId of req.resourceIds) {
    const pf = await deps.preflightItem(resourceId);
    if (!pf.listed) {
      return {
        batchId,
        status: "preflight_failed",
        maxTotalUsdc: req.maxTotalUsdc,
        totalPreflightUsdc: 0,
        totalPaidUsdc: 0,
        completedCount: 0,
        reusedCount: 0,
        failedCount: 0,
        skippedCount: req.resourceIds.length,
        reason: `Resource "${resourceId}" is not listed for purchase.`,
        items: [],
      };
    }
    preflights.push(pf);
  }

  const totalPreflightUsdc = Number(
    preflights.reduce((sum, item) => sum + item.priceUsdc, 0).toFixed(7),
  );

  // 2. Enforce overall maxTotalUsdc cap before any payment is executed.
  if (totalPreflightUsdc > req.maxTotalUsdc) {
    return {
      batchId,
      status: "budget_exceeded",
      maxTotalUsdc: req.maxTotalUsdc,
      totalPreflightUsdc,
      totalPaidUsdc: 0,
      completedCount: 0,
      reusedCount: 0,
      failedCount: 0,
      skippedCount: preflights.length,
      reason: `Total preflight cost (${totalPreflightUsdc} USDC) exceeds maxTotalUsdc (${req.maxTotalUsdc} USDC). Zero payments executed.`,
      items: [],
    };
  }

  // 3. Enforce spend policy before any payment is executed.
  if (deps.checkSpendPolicy) {
    const policy = deps.checkSpendPolicy(
      totalPreflightUsdc,
      preflights.map((p) => p.priceUsdc),
    );
    if (!policy.allowed) {
      return {
        batchId,
        status: "policy_rejected",
        maxTotalUsdc: req.maxTotalUsdc,
        totalPreflightUsdc,
        totalPaidUsdc: 0,
        completedCount: 0,
        reusedCount: 0,
        failedCount: 0,
        skippedCount: preflights.length,
        reason: policy.reason ?? "Batch purchase rejected by spend policy.",
        items: [],
      };
    }
  }

  // 4. Dry-run summary without executing any payment.
  if (req.dryRun) {
    const dryItems: BatchBuyItemResult[] = preflights.map((pf) => {
      const idempotencyKey = deriveBatchItemIdempotencyKey(batchId, pf.resourceId);
      const cached = store.get(idempotencyKey);
      return {
        resourceId: pf.resourceId,
        idempotencyKey,
        priceUsdc: pf.priceUsdc,
        status: "dry_run",
        reusedCheckpoint: cached?.status === "completed",
        txHash: cached?.txHash,
        receiptId: cached?.receiptId,
      };
    });
    return {
      batchId,
      status: "dry_run",
      maxTotalUsdc: req.maxTotalUsdc,
      totalPreflightUsdc,
      totalPaidUsdc: 0,
      completedCount: 0,
      reusedCount: dryItems.filter((i) => i.reusedCheckpoint).length,
      failedCount: 0,
      skippedCount: 0,
      items: dryItems,
    };
  }

  // 5. Execute sequentially with per-item checkpointing.
  const items: BatchBuyItemResult[] = [];
  let totalPaidUsdc = 0;
  let completedCount = 0;
  let reusedCount = 0;
  let failedCount = 0;
  let skippedCount = 0;
  let halted = false;

  for (const pf of preflights) {
    const idempotencyKey = deriveBatchItemIdempotencyKey(batchId, pf.resourceId);
    if (halted) {
      skippedCount += 1;
      items.push({
        resourceId: pf.resourceId,
        idempotencyKey,
        priceUsdc: pf.priceUsdc,
        status: "skipped",
        reusedCheckpoint: false,
      });
      continue;
    }

    const existing = store.get(idempotencyKey);
    if (existing && existing.status === "completed") {
      completedCount += 1;
      reusedCount += 1;
      items.push({ ...existing, reusedCheckpoint: true });
      continue;
    }

    try {
      const purchase = await deps.executePurchase({
        resourceId: pf.resourceId,
        idempotencyKey,
        priceUsdc: pf.priceUsdc,
      });
      const result: BatchBuyItemResult = {
        resourceId: pf.resourceId,
        idempotencyKey,
        priceUsdc: pf.priceUsdc,
        status: "completed",
        reusedCheckpoint: false,
        txHash: purchase.txHash,
        receiptId: purchase.receiptId,
      };
      store.set(idempotencyKey, result);
      totalPaidUsdc = Number((totalPaidUsdc + pf.priceUsdc).toFixed(7));
      completedCount += 1;
      items.push(result);
    } catch (err) {
      failedCount += 1;
      items.push({
        resourceId: pf.resourceId,
        idempotencyKey,
        priceUsdc: pf.priceUsdc,
        status: "failed",
        reusedCheckpoint: false,
        error: err instanceof Error ? err.message : String(err),
      });
      if (stopOnError) {
        halted = true;
      }
    }
  }

  const status: BatchBuyOverallStatus =
    failedCount === 0
      ? "completed"
      : completedCount > 0
        ? "partial_failure"
        : "failed";

  return {
    batchId,
    status,
    maxTotalUsdc: req.maxTotalUsdc,
    totalPreflightUsdc,
    totalPaidUsdc,
    completedCount,
    reusedCount,
    failedCount,
    skippedCount,
    items,
  };
}

/** Test-only helper to clear the default checkpoint store. */
export function _clearBatchBuyCheckpoints(): void {
  defaultCheckpointStore.clear();
}
