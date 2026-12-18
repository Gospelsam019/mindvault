import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { VerifiedOnChainBadge } from "./VerifiedOnChainBadge.js";

describe("VerifiedOnChainBadge", () => {
  it("displays 'Verified on-chain' label for the registered status", () => {
    render(<VerifiedOnChainBadge onchainStatus="registered" />);
    expect(screen.getByText("Verified on-chain")).toBeInTheDocument();
  });

  it("displays the ✓ icon for the registered status", () => {
    render(<VerifiedOnChainBadge onchainStatus="registered" />);
    expect(screen.getByText("✓")).toBeInTheDocument();
  });

  it("displays 'Registration pending' and ⏳ for the pending status", () => {
    render(<VerifiedOnChainBadge onchainStatus="pending" />);
    expect(screen.getByText("Registration pending")).toBeInTheDocument();
    expect(screen.getByText("⏳")).toBeInTheDocument();
  });

  it("displays 'Registration failed' and ✗ for the failed status", () => {
    render(<VerifiedOnChainBadge onchainStatus="failed" />);
    expect(screen.getByText("Registration failed")).toBeInTheDocument();
    expect(screen.getByText("✗")).toBeInTheDocument();
  });

  it("displays 'Not on-chain' and ○ for the none status", () => {
    render(<VerifiedOnChainBadge onchainStatus="none" />);
    expect(screen.getByText("Not on-chain")).toBeInTheDocument();
    expect(screen.getByText("○")).toBeInTheDocument();
  });

  it("sets the title attribute to the status label for tooltip accessibility", () => {
    render(<VerifiedOnChainBadge onchainStatus="registered" />);
    // The span with the label text also carries a title.
    const badge = screen.getByTitle("Verified on-chain");
    expect(badge).toBeInTheDocument();
  });

  it("forwards an extra className onto the badge element", () => {
    render(<VerifiedOnChainBadge onchainStatus="registered" className="my-custom-class" />);
    const badge = screen.getByTitle("Verified on-chain");
    expect(badge).toHaveClass("my-custom-class");
  });

  it("renders all four statuses without throwing", () => {
    const statuses = ["none", "pending", "registered", "failed"] as const;
    for (const s of statuses) {
      const { unmount } = render(<VerifiedOnChainBadge onchainStatus={s} />);
      unmount();
    }
  });
});
