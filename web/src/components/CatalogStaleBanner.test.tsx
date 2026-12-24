import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { CatalogStaleBanner } from "./CatalogStaleBanner.js";

describe("CatalogStaleBanner", () => {
  it("renders the offline heading", () => {
    render(<CatalogStaleBanner syncedAt={null} />);
    expect(screen.getByText(/offline/i)).toBeInTheDocument();
  });

  it("exposes role='status' so screen readers announce cache staleness", () => {
    render(<CatalogStaleBanner syncedAt={null} />);
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("shows a generic message when syncedAt is null", () => {
    render(<CatalogStaleBanner syncedAt={null} />);
    expect(screen.getByText(/showing cached catalog\. connect to refresh\./i)).toBeInTheDocument();
  });

  it("includes the syncedAt timestamp in the message when provided", () => {
    const date = new Date("2024-03-15T10:30:00.000Z");
    render(<CatalogStaleBanner syncedAt={date} />);
    // The component uses toLocaleString() — just assert the timestamp is present in some form.
    expect(screen.getByRole("status").textContent).toContain(date.toLocaleString());
  });

  it("includes 'Connect to refresh' guidance regardless of syncedAt value", () => {
    render(<CatalogStaleBanner syncedAt={new Date()} />);
    expect(screen.getByRole("status").textContent).toMatch(/connect to refresh/i);
  });

  it("does not render any interactive elements (is a purely informational banner)", () => {
    render(<CatalogStaleBanner syncedAt={null} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });
});
