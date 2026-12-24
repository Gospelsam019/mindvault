import { getActiveWalletAdapter, type WalletAdapter } from "../lib/walletAdapter.js";

/**
 * Human-readable label for a Stellar network passphrase.
 */
export function networkLabel(passphrase: string): string {
  if (passphrase.includes("Test")) return "Stellar Testnet";
  if (passphrase.includes("Public")) return "Stellar Mainnet";
  return passphrase;
}

/**
 * Structured result of a network check, exposing the exact expected and
 * connected network names so the UI can render a precise mismatch banner.
 */
export interface NetworkCheckResult {
  mismatch: boolean;
  expected: string;
  connected: string | null;
  walletName: string;
  message: string | null;
}

/**
 * Checks that the connected wallet's active network matches the passphrase the
 * server returned. Returns a warning string when they differ, or null when they
 * match (or when the wallet does not expose network details).
 */
export async function checkNetwork(
  expectedPassphrase: string,
  adapter?: WalletAdapter | null,
): Promise<string | null> {
  const result = await checkNetworkDetails(expectedPassphrase, adapter);
  return result.message;
}

/**
 * Like {@link checkNetwork} but returns the full structured result, including
 * the exact expected vs connected network names for banner rendering.
 */
export async function checkNetworkDetails(
  expectedPassphrase: string,
  adapter?: WalletAdapter | null,
): Promise<NetworkCheckResult> {
  const active = adapter ?? getActiveWalletAdapter();
  const expected = networkLabel(expectedPassphrase);

  let actual: string | undefined;
  const walletName = active?.name ?? "Freighter";

  if (active) {
    if (!active.getNetworkDetails) {
      return { mismatch: false, expected, connected: null, walletName, message: null };
    }
    try {
      const details = await active.getNetworkDetails();
      actual = details?.networkPassphrase;
    } catch {
      return { mismatch: false, expected, connected: null, walletName, message: null };
    }
  } else {
    try {
      const freighter = await import("@stellar/freighter-api");
      const result = await freighter.getNetworkDetails();
      if ("error" in result && result.error) {
        // can't check — let signing handle it
        return { mismatch: false, expected, connected: null, walletName, message: null };
      }
      actual = (result as any).networkPassphrase ?? (result as any).result?.networkPassphrase;
    } catch {
      return { mismatch: false, expected, connected: null, walletName, message: null };
    }
  }

  if (!actual || actual === expectedPassphrase) {
    return { mismatch: false, expected, connected: actual ? networkLabel(actual) : null, walletName, message: null };
  }

  const connected = networkLabel(actual);
  return {
    mismatch: true,
    expected,
    connected,
    walletName,
    message: `Network mismatch: your wallet is connected to ${connected}, but ${expected} is expected. Switch ${walletName} to ${expected} before signing.`,
  };
}
