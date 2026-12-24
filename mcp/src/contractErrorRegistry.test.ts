import { describe, it, expect } from "vitest";
import { Errors } from "@mindvault/registry-client";
import {
  CONTRACT_ERROR_REMEDIATION_REGISTRY,
  explainContractError,
  checkContractErrorParity,
} from "./errorMapping.js";

describe("contract-error-to-remediation registry (#437)", () => {
  it("maps 100% of vault-registry generated Errors variants with structured remediation", () => {
    const parity = checkContractErrorParity(Errors);
    expect(parity.ok).toBe(true);
    expect(parity.missing).toEqual([]);

    for (const [rawCode, def] of Object.entries(Errors)) {
      const code = Number(rawCode);
      const entry = CONTRACT_ERROR_REMEDIATION_REGISTRY[code];
      expect(entry, `Missing mapping for #${code} (${def.message})`).toBeDefined();
      expect(entry.code).toBe(code);
      expect(entry.name).toBe(def.message);
      expect(typeof entry.retryable).toBe("boolean");
      expect(entry.userMessage.length).toBeGreaterThan(0);
      expect(entry.recoverySteps.length).toBeGreaterThan(0);
    }
  });

  it("fails parity check with the exact missing variant name when a new variant is unmapped", () => {
    const extendedErrors = {
      ...Errors,
      999: { message: "HypotheticalNewVariant" },
    };
    const parity = checkContractErrorParity(extendedErrors);
    expect(parity.ok).toBe(false);
    expect(parity.missing).toEqual([{ code: 999, name: "HypotheticalNewVariant" }]);
  });

  it("explains contract errors by numeric code, Soroban HostError string, and variant name", () => {
    const byCode = explainContractError(40);
    expect(byCode?.name).toBe("ContractPaused");
    expect(byCode?.recoverySteps.length).toBeGreaterThan(0);

    const byHostString = explainContractError("HostError: Error(Contract, #47)");
    expect(byHostString?.name).toBe("PaymentAmountMismatch");

    const byName = explainContractError("DuplicateReceipt");
    expect(byName?.code).toBe(38);
    expect(byName?.recoverySteps.some((s) => s.includes("mindvault_reconcile_purchases"))).toBe(
      true,
    );

    expect(explainContractError(99999)).toBeNull();
    expect(explainContractError("NonExistentError")).toBeNull();
  });
});
