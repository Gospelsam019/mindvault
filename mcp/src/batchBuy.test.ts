import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  executeBatchBuy,
  deriveBatchItemIdempotencyKey,
  MAX_BATCH_BUY_ITEMS,
  _clearBatchBuyCheckpoints,
} from "./batchBuy.js";

beforeEach(() => {
  _clearBatchBuyCheckpoints();
});

describe("mindvault_buy_batch orchestration (#439)", () => {
  it("rejects batch when total preflight cost exceeds maxTotalUsdc and executes zero payments", async () => {
    const executePurchase = vi.fn();
    const res = await executeBatchBuy(
      {
        resourceIds: ["res-1", "res-2", "res-3"],
        maxTotalUsdc: 5,
        batchId: "batch-budget-1",
      },
      {
        preflightItem: async (resourceId) => ({ resourceId, listed: true, priceUsdc: 2.5 }),
        executePurchase,
      },
    );

    expect(res.status).toBe("budget_exceeded");
    expect(res.totalPreflightUsdc).toBe(7.5);
    expect(res.totalPaidUsdc).toBe(0);
    expect(executePurchase).not.toHaveBeenCalled();
  });

  it("resumes a partially failed batch with the same batchId without re-paying completed items", async () => {
    const checkpointStore = new Map();
    let failRes2 = true;
    const executePurchase = vi.fn(async ({ resourceId, idempotencyKey }) => {
      if (resourceId === "res-2" && failRes2) {
        throw new Error("x402 settlement timeout");
      }
      return { txHash: `tx_${resourceId}`, receiptId: `rcpt_${idempotencyKey.slice(0, 8)}` };
    });

    const firstRun = await executeBatchBuy(
      {
        resourceIds: ["res-1", "res-2", "res-3"],
        maxTotalUsdc: 10,
        batchId: "batch-resume-42",
        stopOnError: true,
      },
      {
        preflightItem: async (resourceId) => ({ resourceId, listed: true, priceUsdc: 2 }),
        executePurchase,
        checkpointStore,
      },
    );

    expect(firstRun.status).toBe("partial_failure");
    expect(firstRun.completedCount).toBe(1);
    expect(firstRun.failedCount).toBe(1);
    expect(firstRun.skippedCount).toBe(1);
    expect(firstRun.totalPaidUsdc).toBe(2);
    expect(executePurchase).toHaveBeenCalledTimes(2);

    // Retry with the same batchId after transient failure clears.
    failRes2 = false;
    const secondRun = await executeBatchBuy(
      {
        resourceIds: ["res-1", "res-2", "res-3"],
        maxTotalUsdc: 10,
        batchId: "batch-resume-42",
        stopOnError: true,
      },
      {
        preflightItem: async (resourceId) => ({ resourceId, listed: true, priceUsdc: 2 }),
        executePurchase,
        checkpointStore,
      },
    );

    expect(secondRun.status).toBe("completed");
    expect(secondRun.completedCount).toBe(3);
    expect(secondRun.reusedCount).toBe(1);
    expect(secondRun.totalPaidUsdc).toBe(4);
    // res-1 was NOT paid again; only res-2 and res-3 were executed on retry.
    expect(executePurchase).toHaveBeenCalledTimes(4);
    expect(secondRun.items[0].reusedCheckpoint).toBe(true);
    expect(secondRun.items[0].txHash).toBe("tx_res-1");
  });

  it("supports dryRun: true summary without executing any payment", async () => {
    const executePurchase = vi.fn();
    const res = await executeBatchBuy(
      {
        resourceIds: ["res-a", "res-b"],
        maxTotalUsdc: 10,
        batchId: "batch-dry-1",
        dryRun: true,
      },
      {
        preflightItem: async (resourceId) => ({ resourceId, listed: true, priceUsdc: 1.5 }),
        executePurchase,
      },
    );

    expect(res.status).toBe("dry_run");
    expect(res.totalPreflightUsdc).toBe(3);
    expect(res.totalPaidUsdc).toBe(0);
    expect(res.items).toHaveLength(2);
    expect(res.items.every((i) => i.status === "dry_run")).toBe(true);
    expect(executePurchase).not.toHaveBeenCalled();
  });

  it("enforces MAX_BATCH_BUY_ITEMS and deterministic idempotency keys", async () => {
    const tooMany = Array.from({ length: MAX_BATCH_BUY_ITEMS + 1 }, (_, i) => `r-${i}`);
    await expect(
      executeBatchBuy(
        { resourceIds: tooMany, maxTotalUsdc: 100 },
        {
          preflightItem: async (resourceId) => ({ resourceId, listed: true, priceUsdc: 1 }),
          executePurchase: async () => ({ txHash: "tx" }),
        },
      ),
    ).rejects.toThrow(/at most 10/);

    expect(deriveBatchItemIdempotencyKey("b1", "r1")).toBe(
      deriveBatchItemIdempotencyKey("b1", "r1"),
    );
    expect(deriveBatchItemIdempotencyKey("b1", "r1")).not.toBe(
      deriveBatchItemIdempotencyKey("b2", "r1"),
    );
  });
});
