import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { ExplorerLink } from "./ExplorerLink.js";

// The explorer URL helpers read VITE_STELLAR_NETWORK from import.meta.env,
// which is resolved at module-load time. We spy on the builder functions
// directly so tests stay independent of the environment default (testnet).
vi.mock("../lib/stellarExplorer.js", () => ({
  explorerTxUrl: (txHash: string) => `https://stellar.expert/explorer/testnet/tx/${txHash}`,
  explorerAccountUrl: (address: string) =>
    `https://stellar.expert/explorer/testnet/account/${address}`,
  explorerContractUrl: (contractId: string) =>
    `https://stellar.expert/explorer/testnet/contract/${contractId}`,
}));

afterEach(() => {
  vi.restoreAllMocks();
});

const TX_HASH = "abc123def456abc123def456abc123def456abc123def456abc123def456abc1";
const ACCOUNT = "GBZXN7PIRZGNMHGA7MUUUF4GWPY5AYPGZIXRYDFXGKQKJWIJVJKQPI6";
const CONTRACT = "CBVJJJNDFQKIISGHBQKFMUOTEHBDOEPNIFUOKQFLNMHRECX5FBLQOOCI";

describe("ExplorerLink – URL generation", () => {
  it("generates a testnet transaction URL for type='tx'", () => {
    render(<ExplorerLink type="tx" value={TX_HASH} />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${TX_HASH}`);
  });

  it("generates a testnet account URL for type='account'", () => {
    render(<ExplorerLink type="account" value={ACCOUNT} />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute(
      "href",
      `https://stellar.expert/explorer/testnet/account/${ACCOUNT}`,
    );
  });

  it("generates a testnet contract URL for type='contract'", () => {
    render(<ExplorerLink type="contract" value={CONTRACT} />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute(
      "href",
      `https://stellar.expert/explorer/testnet/contract/${CONTRACT}`,
    );
  });
});

describe("ExplorerLink – security attributes", () => {
  it("sets rel='noopener noreferrer' on every link", () => {
    render(<ExplorerLink type="tx" value={TX_HASH} />);
    expect(screen.getByRole("link")).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("opens in a new tab (target='_blank')", () => {
    render(<ExplorerLink type="account" value={ACCOUNT} />);
    expect(screen.getByRole("link")).toHaveAttribute("target", "_blank");
  });
});

describe("ExplorerLink – content", () => {
  it("renders the default label when no children are provided", () => {
    render(<ExplorerLink type="tx" value={TX_HASH} />);
    expect(screen.getByText("View on Stellar Explorer")).toBeInTheDocument();
  });

  it("renders custom children instead of the default label", () => {
    render(
      <ExplorerLink type="account" value={ACCOUNT}>
        {ACCOUNT.slice(0, 6)}…{ACCOUNT.slice(-4)}
      </ExplorerLink>,
    );
    expect(screen.getByText(`${ACCOUNT.slice(0, 6)}…${ACCOUNT.slice(-4)}`)).toBeInTheDocument();
    expect(screen.queryByText("View on Stellar Explorer")).not.toBeInTheDocument();
  });

  it("sets title='View on Stellar Explorer' for tooltip accessibility", () => {
    render(<ExplorerLink type="tx" value={TX_HASH} />);
    expect(screen.getByRole("link")).toHaveAttribute("title", "View on Stellar Explorer");
  });

  it("forwards an extra className onto the anchor element", () => {
    render(<ExplorerLink type="tx" value={TX_HASH} className="text-xs" />);
    expect(screen.getByRole("link")).toHaveClass("text-xs");
  });
});
