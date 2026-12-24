#!/usr/bin/env node
/**
 * Parity check script (#437): verifies that every error variant in
 * `@mindvault/registry-client` generated `Errors` has a matching entry in
 * `CONTRACT_ERROR_REMEDIATION_REGISTRY`.
 */

import { Errors } from "@mindvault/registry-client";
import { checkContractErrorParity } from "../dist/contractErrorRegistry.js";

const result = checkContractErrorParity(Errors);
if (!result.ok) {
  const missingList = result.missing.map((m) => `#${m.code} (${m.name})`).join(", ");
  console.error(
    `[check-contract-errors] Missing MCP remediation mappings for vault-registry errors: ${missingList}`,
  );
  process.exit(1);
}

console.log(
  `[check-contract-errors] OK: all ${Object.keys(Errors).length} vault-registry error variants are mapped.`,
);
