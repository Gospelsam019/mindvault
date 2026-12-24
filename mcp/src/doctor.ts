/**
 * One-command deployment diagnostics (`mindvault-mcp doctor`) (#438).
 *
 * Unifies environment/config checks, state directory permissions, active
 * profile validation, server `/ready` reachability, Soroban RPC health,
 * contract binding compatibility, and XLM/USDC wallet balance checks into
 * a single human-readable or JSON report.
 *
 * Exit codes:
 * - 0: all checks passed (or warnings only)
 * - 2: configuration / local environment error
 * - 3: remote connectivity / upstream check failure
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { collectStartupDiagnostics, redactSecrets } from "./diagnostics.js";

export type DoctorCheckStatus = "pass" | "warn" | "fail";
export type DoctorCheckCategory = "config" | "remote";

export interface DoctorCheck {
  id: string;
  label: string;
  category: DoctorCheckCategory;
  status: DoctorCheckStatus;
  detail: string;
}

export interface DoctorReport {
  schema: "mindvault.doctor/v1";
  timestamp: string;
  profile: string;
  ok: boolean;
  exitCode: 0 | 2 | 3;
  checks: DoctorCheck[];
}

export interface ParsedDoctorArgs {
  isDoctor: boolean;
  json: boolean;
  profile?: string;
}

export function parseDoctorArgs(argv: string[]): ParsedDoctorArgs {
  if (argv[0] !== "doctor") {
    return { isDoctor: false, json: false };
  }
  let json = false;
  let profile: string | undefined;
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") {
      json = true;
    } else if (arg === "--profile" && i + 1 < argv.length) {
      profile = argv[++i];
    } else if (arg.startsWith("--profile=")) {
      profile = arg.slice("--profile=".length);
    }
  }
  return { isDoctor: true, json, profile };
}

export interface DoctorOptions {
  env?: NodeJS.ProcessEnv;
  profile?: string;
  nodeVersion?: string;
  stateDir?: string;
  fetchFn?: typeof fetch;
  now?: () => Date;
}

function sanitizeCheck(check: DoctorCheck): DoctorCheck {
  return {
    ...check,
    detail: redactSecrets(check.detail),
  };
}

export function computeDoctorExitCode(checks: DoctorCheck[]): 0 | 2 | 3 {
  if (checks.some((c) => c.category === "config" && c.status === "fail")) {
    return 2;
  }
  if (checks.some((c) => c.category === "remote" && c.status === "fail")) {
    return 3;
  }
  return 0;
}

export async function runDoctor(opts: DoctorOptions = {}): Promise<DoctorReport> {
  const env = opts.env ?? process.env;
  const profile = opts.profile ?? env.MINDVAULT_PROFILE ?? "default";
  const nodeVersion = opts.nodeVersion ?? process.versions.node;
  const stateDir =
    opts.stateDir ?? env.MINDVAULT_STATE_DIR ?? path.join(os.homedir(), ".mindvault");
  const fetchFn = opts.fetchFn ?? globalThis.fetch;
  const checks: DoctorCheck[] = [];

  // 1. Node / runtime version check
  const major = Number.parseInt(nodeVersion.split(".")[0] ?? "0", 10);
  checks.push(
    sanitizeCheck({
      id: "node_version",
      label: "Node.js runtime",
      category: "config",
      status: major >= 20 ? "pass" : "fail",
      detail:
        major >= 20
          ? `Node.js v${nodeVersion} (>= 20 required)`
          : `Node.js v${nodeVersion} is unsupported; upgrade to >= 20`,
    }),
  );

  // 2. State directory permissions check
  try {
    if (fs.existsSync(stateDir)) {
      const stat = fs.statSync(stateDir);
      const mode = stat.mode & 0o777;
      const worldAccessible = (mode & 0o007) !== 0;
      checks.push(
        sanitizeCheck({
          id: "state_dir",
          label: "State directory permissions",
          category: "config",
          status: worldAccessible ? "warn" : "pass",
          detail: worldAccessible
            ? `${stateDir} has permissive mode 0${mode.toString(8)}; recommend chmod 700`
            : `${stateDir} exists with mode 0${mode.toString(8)}`,
        }),
      );
    } else {
      checks.push(
        sanitizeCheck({
          id: "state_dir",
          label: "State directory permissions",
          category: "config",
          status: "warn",
          detail: `${stateDir} does not exist yet (will be created on first state write)`,
        }),
      );
    }
  } catch (err) {
    checks.push(
      sanitizeCheck({
        id: "state_dir",
        label: "State directory permissions",
        category: "config",
        status: "fail",
        detail: `Cannot inspect ${stateDir}: ${err instanceof Error ? err.message : String(err)}`,
      }),
    );
  }

  // 3. Active profile & environment diagnostics
  const startupDiags = collectStartupDiagnostics(env, typeof fetchFn === "function");
  const configErrors = startupDiags.filter((d) => d.severity === "error");
  const configWarnings = startupDiags.filter((d) => d.severity === "warning");
  checks.push(
    sanitizeCheck({
      id: "profile_validity",
      label: "Active profile & environment",
      category: "config",
      status: configErrors.length > 0 ? "fail" : configWarnings.length > 0 ? "warn" : "pass",
      detail:
        configErrors.length > 0
          ? configErrors.map((d) => `${d.variable}: ${d.message}`).join("; ")
          : configWarnings.length > 0
            ? configWarnings.map((d) => `${d.variable}: ${d.message}`).join("; ")
            : `Profile "${profile}" configuration is valid`,
    }),
  );

  // 4. Server /ready reachability
  const apiUrl = (env.MINDVAULT_API_URL ?? "http://localhost:3001").replace(/\/+$/, "");
  try {
    const res = await fetchFn(`${apiUrl}/ready`);
    checks.push(
      sanitizeCheck({
        id: "server_ready",
        label: "MindVault API /ready",
        category: "remote",
        status: res.ok ? "pass" : "fail",
        detail: res.ok
          ? `${apiUrl}/ready responded HTTP ${res.status}`
          : `${apiUrl}/ready returned HTTP ${res.status}`,
      }),
    );
  } catch (err) {
    checks.push(
      sanitizeCheck({
        id: "server_ready",
        label: "MindVault API /ready",
        category: "remote",
        status: "fail",
        detail: `Unreachable (${apiUrl}/ready): ${err instanceof Error ? err.message : String(err)}`,
      }),
    );
  }

  // 5. Soroban RPC health
  const rpcUrl = env.SOROBAN_RPC_URL ?? "https://soroban-testnet.stellar.org";
  try {
    const res = await fetchFn(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
    });
    checks.push(
      sanitizeCheck({
        id: "soroban_rpc",
        label: "Soroban RPC health",
        category: "remote",
        status: res.ok ? "pass" : "fail",
        detail: res.ok
          ? `${rpcUrl} healthy (HTTP ${res.status})`
          : `${rpcUrl} returned HTTP ${res.status}`,
      }),
    );
  } catch (err) {
    checks.push(
      sanitizeCheck({
        id: "soroban_rpc",
        label: "Soroban RPC health",
        category: "remote",
        status: "fail",
        detail: `Unreachable (${rpcUrl}): ${err instanceof Error ? err.message : String(err)}`,
      }),
    );
  }

  // 6. Contract binding compatibility
  const contractId = env.MINDVAULT_REGISTRY_CONTRACT_ID;
  if (!contractId) {
    checks.push(
      sanitizeCheck({
        id: "contract_binding",
        label: "Contract binding compatibility",
        category: "config",
        status: "warn",
        detail: "MINDVAULT_REGISTRY_CONTRACT_ID not set; skipping on-chain binding check",
      }),
    );
  } else if (!/^C[A-Z2-7]{55}$/.test(contractId)) {
    checks.push(
      sanitizeCheck({
        id: "contract_binding",
        label: "Contract binding compatibility",
        category: "config",
        status: "fail",
        detail: `Invalid MINDVAULT_REGISTRY_CONTRACT_ID format: ${contractId}`,
      }),
    );
  } else {
    checks.push(
      sanitizeCheck({
        id: "contract_binding",
        label: "Contract binding compatibility",
        category: "remote",
        status: "pass",
        detail: `Contract ID ${contractId} format valid`,
      }),
    );
  }

  // 7. XLM / USDC wallet balances
  const publicKey = env.STELLAR_PUBLIC_KEY;
  const horizonUrl = (env.HORIZON_URL ?? "https://horizon-testnet.stellar.org").replace(
    /\/+$/,
    "",
  );
  if (!publicKey) {
    checks.push(
      sanitizeCheck({
        id: "wallet_balances",
        label: "Wallet XLM/USDC balances",
        category: "config",
        status: "warn",
        detail: "No STELLAR_PUBLIC_KEY configured; read-only mode",
      }),
    );
  } else {
    try {
      const res = await fetchFn(`${horizonUrl}/accounts/${publicKey}`);
      if (!res.ok) {
        checks.push(
          sanitizeCheck({
            id: "wallet_balances",
            label: "Wallet XLM/USDC balances",
            category: "remote",
            status: "fail",
            detail: `Horizon returned HTTP ${res.status} for ${publicKey}`,
          }),
        );
      } else {
        const body = (await res.json()) as {
          balances?: Array<{ asset_type?: string; asset_code?: string; balance?: string }>;
        };
        const balances = body.balances ?? [];
        const xlm = balances.find((b) => b.asset_type === "native")?.balance ?? "0";
        const usdc = balances.find((b) => b.asset_code === "USDC")?.balance ?? "0";
        checks.push(
          sanitizeCheck({
            id: "wallet_balances",
            label: "Wallet XLM/USDC balances",
            category: "remote",
            status: "pass",
            detail: `XLM=${xlm}, USDC=${usdc}`,
          }),
        );
      }
    } catch (err) {
      checks.push(
        sanitizeCheck({
          id: "wallet_balances",
          label: "Wallet XLM/USDC balances",
          category: "remote",
          status: "fail",
          detail: `Horizon unreachable: ${err instanceof Error ? err.message : String(err)}`,
        }),
      );
    }
  }

  const exitCode = computeDoctorExitCode(checks);
  return {
    schema: "mindvault.doctor/v1",
    timestamp: (opts.now ?? (() => new Date()))().toISOString(),
    profile,
    ok: exitCode === 0,
    exitCode,
    checks,
  };
}

export function formatDoctorReport(report: DoctorReport, json: boolean): string {
  if (json) {
    return redactSecrets(JSON.stringify(report, null, 2));
  }
  const lines = [
    `MindVault MCP Doctor (profile: ${report.profile})`,
    ...report.checks.map((c) => {
      const badge = c.status === "pass" ? "PASS" : c.status === "warn" ? "WARN" : "FAIL";
      return `[${badge}] ${c.label}: ${c.detail}`;
    }),
    `Summary: ${report.ok ? "OK" : `FAILED (exit code ${report.exitCode})`}`,
  ];
  return redactSecrets(lines.join("\n"));
}
