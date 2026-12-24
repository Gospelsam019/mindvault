import { describe, it, expect, vi } from "vitest";
import { parseDoctorArgs, runDoctor, formatDoctorReport } from "./doctor.js";

describe("mindvault-mcp doctor CLI (#438)", () => {
  it("parses doctor subcommand flags (--json, --profile)", () => {
    expect(parseDoctorArgs(["doctor"])).toEqual({
      isDoctor: true,
      json: false,
      profile: undefined,
    });
    expect(parseDoctorArgs(["doctor", "--json", "--profile", "staging"])).toEqual({
      isDoctor: true,
      json: true,
      profile: "staging",
    });
    expect(parseDoctorArgs(["doctor", "--profile=prod"])).toEqual({
      isDoctor: true,
      json: false,
      profile: "prod",
    });
    expect(parseDoctorArgs(["--http"])).toEqual({ isDoctor: false, json: false });
  });

  it("returns exitCode 0 and valid JSON schema when all checks pass", async () => {
    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/ready")) {
        return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
      }
      if (url.includes("accounts/")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            balances: [
              { asset_type: "native", balance: "100.0000000" },
              { asset_code: "USDC", balance: "25.0000000" },
            ],
          }),
        } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ result: { status: "healthy" } }) } as Response;
    }) as unknown as typeof fetch;

    const report = await runDoctor({
      env: {
        MINDVAULT_API_URL: "https://api.example.com",
        SOROBAN_RPC_URL: "https://soroban-testnet.stellar.org",
        STELLAR_PUBLIC_KEY: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
      },
      nodeVersion: "22.0.0",
      fetchFn,
    });

    expect(report.ok).toBe(true);
    expect(report.exitCode).toBe(0);
    expect(report.schema).toBe("mindvault.doctor/v1");

    const parsed = JSON.parse(formatDoctorReport(report, true));
    expect(parsed.schema).toBe("mindvault.doctor/v1");
    expect(Array.isArray(parsed.checks)).toBe(true);
  });

  it("returns exitCode 2 on config errors and exitCode 3 on remote connectivity failures", async () => {
    const okFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({}),
    })) as unknown as typeof fetch;

    const configFail = await runDoctor({
      env: { MINDVAULT_API_URL: "https://api.example.com" },
      nodeVersion: "18.0.0",
      fetchFn: okFetch,
    });
    expect(configFail.exitCode).toBe(2);

    const failFetch = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;

    const remoteFail = await runDoctor({
      env: { MINDVAULT_API_URL: "https://api.example.com" },
      nodeVersion: "22.0.0",
      fetchFn: failFetch,
    });
    expect(remoteFail.exitCode).toBe(3);
  });

  it("redacts Stellar secret keys from both human and JSON output", async () => {
    const fakeSecret = "SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const failFetch = vi.fn(async () => {
      throw new Error(`failed with secret ${fakeSecret}`);
    }) as unknown as typeof fetch;

    const report = await runDoctor({
      env: { MINDVAULT_API_URL: "https://api.example.com" },
      nodeVersion: "22.0.0",
      fetchFn: failFetch,
    });

    const text = formatDoctorReport(report, false);
    const json = formatDoctorReport(report, true);
    expect(text).not.toContain(fakeSecret);
    expect(json).not.toContain(fakeSecret);
  });
});
