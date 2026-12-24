/**
 * Contract-error-to-remediation registry synchronized with `@mindvault/registry-client` (#437).
 *
 * Maps every numeric Soroban `vault-registry` contract error variant to a
 * structured `{ code, name, retryable, userMessage, recoverySteps }` entry so
 * AI agents and `mindvault_explain_error` never surface raw `Error(Contract, #N)`
 * codes without actionable remediation.
 */

import { CONTRACT_ERRORS, Errors } from "@mindvault/registry-client";

export interface ContractErrorRemediation {
  code: number;
  name: string;
  retryable: boolean;
  userMessage: string;
  recoverySteps: string[];
}

const CUSTOM_RECOVERY_STEPS: Partial<Record<number, string[]>> = {
  1: [
    "Inspect the existing on-chain resource with mindvault_registry_lookup.",
    "Choose a new unique resource ID if registering a distinct resource.",
  ],
  2: [
    "Confirm the resource ID exists using mindvault_browse or mindvault_registry_lookup.",
    "If the resource is only in the off-chain catalog, register it on-chain first.",
  ],
  3: [
    "Ensure the price is > 0, within MAX_PRICE, and strictly greater than platform_fee_bps + royalty_bps.",
    "Retry with a valid USDC price.",
  ],
  6: [
    "Verify the active wallet matches the resource owner or required contract role.",
    "Switch profiles if another account owns the resource.",
  ],
  17: [
    "Reduce the resource price below the contract MAX_PRICE ceiling.",
    "Retry the registration or price update.",
  ],
  21: [
    "Metadata is already frozen on-chain; no further freeze action is needed.",
  ],
  22: [
    "Metadata is permanently frozen and cannot be updated.",
    "Publish a new resource version under a new resource ID if changes are required.",
  ],
  32: [
    "Check STELLAR_NETWORK and MINDVAULT_REGISTRY_CONTRACT_ID for a network mismatch.",
    "Switch to the matching network profile and retry.",
  ],
  38: [
    "A purchase receipt already exists for this resource and buyer.",
    "Use mindvault_reconcile_purchases or mindvault_redownload instead of paying again.",
  ],
  40: [
    "The vault-registry contract is currently paused by the admin.",
    "Wait for the contract to be unpaused before retrying state-changing operations.",
  ],
  42: [
    "A payment receipt with this receipt_id already exists on-chain.",
    "Fetch the existing receipt rather than re-submitting settlement.",
  ],
  47: [
    "Fetch the latest on-chain resource price with mindvault_registry_lookup (bypassing cache).",
    "Re-initiate payment using the current exact price.",
  ],
  48: [
    "This Stellar transaction hash is already linked to a payment receipt.",
    "Reconcile the existing receipt instead of reusing the transaction hash.",
  ],
  50: [
    "Re-nominate the new admin and wait for the required minimum ledger gap before accepting.",
  ],
};

function defaultRecoverySteps(category: string, retryable: boolean): string[] {
  switch (category) {
    case "not_found":
      return [
        "Verify the target identifier with mindvault_registry_lookup or mindvault_browse.",
        "Ensure the record has been created on-chain before retrying.",
      ];
    case "authorization":
      return [
        "Confirm the active wallet holds the required role or ownership on-chain.",
        "Switch to an authorized profile and retry.",
      ];
    case "paused":
      return [
        "The contract is temporarily paused; wait until the admin resumes operations and retry.",
      ];
    case "conflict":
      return [
        "Inspect current on-chain state to confirm whether the operation already completed.",
        "Avoid duplicate submissions; use a new identifier if creating a distinct record.",
      ];
    case "validation":
      return [
        "Validate input arguments against contract bounds and formatting rules.",
        "Correct the invalid parameter and retry the call.",
      ];
    default:
      return retryable
        ? ["Wait briefly and retry the contract call."]
        : ["Inspect on-chain state with mindvault_registry_info and adjust the request before retrying."];
  }
}

function buildRegistry(): Readonly<Record<number, ContractErrorRemediation>> {
  const entries: Record<number, ContractErrorRemediation> = {};
  for (const [rawCode, descriptor] of Object.entries(CONTRACT_ERRORS)) {
    const code = Number(rawCode);
    entries[code] = {
      code,
      name: descriptor.name,
      retryable: descriptor.retryable,
      userMessage: descriptor.description,
      recoverySteps:
        CUSTOM_RECOVERY_STEPS[code] ??
        defaultRecoverySteps(descriptor.category, descriptor.retryable),
    };
  }
  return Object.freeze(entries);
}

/**
 * Complete contract-error-to-remediation registry keyed by numeric Soroban error code.
 */
export const CONTRACT_ERROR_REMEDIATION_REGISTRY: Readonly<
  Record<number, ContractErrorRemediation>
> = buildRegistry();

/**
 * Look up structured remediation for a contract error by numeric code,
 * Soroban `Error(Contract, #N)` message, or variant name (case-insensitive).
 */
export function explainContractError(
  input: number | string,
): ContractErrorRemediation | null {
  if (typeof input === "number") {
    return CONTRACT_ERROR_REMEDIATION_REGISTRY[input] ?? null;
  }
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Match raw numeric string or Soroban `Error(Contract, #N)` / `#N`
  const numericMatch =
    /^(?:Error\(Contract,\s*#?(\d+)\)|#?(\d+))$/i.exec(trimmed) ??
    /Error\(Contract,\s*#?(\d+)\)/i.exec(trimmed);
  if (numericMatch) {
    const code = Number(numericMatch[1] ?? numericMatch[2]);
    return CONTRACT_ERROR_REMEDIATION_REGISTRY[code] ?? null;
  }

  const lower = trimmed.toLowerCase();
  for (const entry of Object.values(CONTRACT_ERROR_REMEDIATION_REGISTRY)) {
    if (entry.name.toLowerCase() === lower) {
      return entry;
    }
  }
  return null;
}

export interface ContractErrorParityResult {
  ok: boolean;
  missing: Array<{ code: number; name: string }>;
}

/**
 * Verify that 100% of generated `vault-registry` error variants have an explicit
 * entry in {@link CONTRACT_ERROR_REMEDIATION_REGISTRY}.
 */
export function checkContractErrorParity(
  generatedErrors: Record<number, { message: string }> = Errors as Record<
    number,
    { message: string }
  >,
  registry: Readonly<Record<number, ContractErrorRemediation>> = CONTRACT_ERROR_REMEDIATION_REGISTRY,
): ContractErrorParityResult {
  const missing: Array<{ code: number; name: string }> = [];
  for (const [rawCode, def] of Object.entries(generatedErrors)) {
    const code = Number(rawCode);
    const mapped = registry[code];
    if (!mapped || mapped.name !== def.message) {
      missing.push({ code, name: def.message });
    }
  }
  return { ok: missing.length === 0, missing };
}
