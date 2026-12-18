import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { Leaderboard } from "./Leaderboard.js";
import { fetchLeaderboard } from "../api/resources.js";

vi.mock("../api/resources.js", () => ({
  fetchLeaderboard: vi.fn(),
}));

// We also need to mock ExplorerLink to avoid VITE_STELLAR_NETWORK env coupling.
vi.mock("./ExplorerLink.js", () => ({
  ExplorerLink: ({
    children,
    value,
  }: {
    children?: React.ReactNode;
    value: string;
    type: string;
    className?: string;
  }) => <a href={`https://stellar.expert/explorer/testnet/account/${value}`}>{children}</a>,
}));

const MOCK_ENTRIES = [
  {
    id: "pub_1",
    name: "Alice Creator",
    walletAddress: "GBZXN7PIRZGNMHGA7MUUUF4GWPY5AYPGZIXRYDFXGKQKJWIJVJKQPI6",
    joinedAt: "2024-01-01T00:00:00.000Z",
    totalResources: 5,
    listedResources: 4,
    verifiedResources: 3,
    totalSales: 42,
    totalEarned: "105.00",
  },
  {
    id: "pub_2",
    name: "Bob Publisher",
    walletAddress: "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGZXG5XUPO3IOWJZ55VLV1",
    joinedAt: "2024-02-01T00:00:00.000Z",
    totalResources: 2,
    listedResources: 2,
    verifiedResources: 1,
    totalSales: 7,
    totalEarned: "17.50",
  },
];

describe("Leaderboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows a loading spinner while the fetch is in flight", () => {
    // Never resolves so we stay in the loading state.
    vi.mocked(fetchLeaderboard).mockReturnValue(new Promise(() => {}));
    render(<Leaderboard />);

    expect(screen.getByText(/loading leaderboard/i)).toBeInTheDocument();
  });

  it("sets aria-busy='true' on the loading container", () => {
    vi.mocked(fetchLeaderboard).mockReturnValue(new Promise(() => {}));
    render(<Leaderboard />);

    // The loading div carries aria-busy and aria-live but no explicit role.
    const container = screen.getByText(/loading leaderboard/i).closest("div[aria-busy]");
    expect(container).toHaveAttribute("aria-busy", "true");
    expect(container).toHaveAttribute("aria-live", "polite");
  });

  it("renders table rows for each entry after a successful fetch", async () => {
    vi.mocked(fetchLeaderboard).mockResolvedValue(MOCK_ENTRIES);
    render(<Leaderboard />);

    await waitFor(() => expect(screen.getByText("Alice Creator")).toBeInTheDocument());
    expect(screen.getByText("Bob Publisher")).toBeInTheDocument();
  });

  it("renders rank numbers starting at 1", async () => {
    vi.mocked(fetchLeaderboard).mockResolvedValue(MOCK_ENTRIES);
    render(<Leaderboard />);

    await waitFor(() => screen.getByText("Alice Creator"));
    // Each row has 6 cells; the first cell is the rank number.
    const rows = screen.getAllByRole("row").slice(1); // skip header row
    expect(rows[0].querySelector("td")).toHaveTextContent("1");
    expect(rows[1].querySelector("td")).toHaveTextContent("2");
  });

  it("displays each entry's sales and earned figures", async () => {
    vi.mocked(fetchLeaderboard).mockResolvedValue(MOCK_ENTRIES);
    render(<Leaderboard />);

    await waitFor(() => screen.getByText("Alice Creator"));
    expect(screen.getByText("42")).toBeInTheDocument(); // sales
    expect(screen.getByText("105.00")).toBeInTheDocument(); // earned
  });

  it("renders truncated wallet addresses as ExplorerLink anchors", async () => {
    vi.mocked(fetchLeaderboard).mockResolvedValue(MOCK_ENTRIES);
    render(<Leaderboard />);

    await waitFor(() => screen.getByText("Alice Creator"));
    const links = screen.getAllByRole("link");
    expect(links.length).toBeGreaterThanOrEqual(2);
    expect(links[0]).toHaveAttribute(
      "href",
      `https://stellar.expert/explorer/testnet/account/${MOCK_ENTRIES[0].walletAddress}`,
    );
  });

  it("shows an empty-state message when the array is empty", async () => {
    vi.mocked(fetchLeaderboard).mockResolvedValue([]);
    render(<Leaderboard />);

    await waitFor(() => expect(screen.getByText(/no publishers yet/i)).toBeInTheDocument());
  });

  it("shows an error banner when the fetch rejects", async () => {
    vi.mocked(fetchLeaderboard).mockRejectedValue(new Error("Failed to fetch leaderboard"));
    render(<Leaderboard />);

    await waitFor(() =>
      expect(
        screen.getByText(/failed to fetch leaderboard|failed to load leaderboard/i),
      ).toBeInTheDocument(),
    );
  });

  it("retries the fetch when the Try again button is clicked", async () => {
    const user = userEvent.setup();
    vi.mocked(fetchLeaderboard)
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce(MOCK_ENTRIES);

    render(<Leaderboard />);

    await waitFor(() => screen.getByRole("button", { name: /try again/i }));
    await user.click(screen.getByRole("button", { name: /try again/i }));

    await waitFor(() => expect(screen.getByText("Alice Creator")).toBeInTheDocument());
  });

  it("renders the table with correct column headers", async () => {
    vi.mocked(fetchLeaderboard).mockResolvedValue(MOCK_ENTRIES);
    render(<Leaderboard />);

    await waitFor(() => screen.getByText("Alice Creator"));
    expect(screen.getByRole("columnheader", { name: "#" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Creator" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Wallet" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Resources" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Sales" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Earned (USDC)" })).toBeInTheDocument();
  });

  it("truncates long wallet addresses in the table cell text", async () => {
    vi.mocked(fetchLeaderboard).mockResolvedValue(MOCK_ENTRIES);
    render(<Leaderboard />);

    await waitFor(() => screen.getByText("Alice Creator"));
    // The full 56-char address should NOT appear verbatim (it's truncated to G...XXXX).
    expect(screen.queryByText(MOCK_ENTRIES[0].walletAddress)).not.toBeInTheDocument();
  });
});
