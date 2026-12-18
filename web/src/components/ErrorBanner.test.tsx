import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { ErrorBanner } from "./ErrorBanner.js";

describe("ErrorBanner", () => {
  it("renders the error message", () => {
    render(<ErrorBanner message="Something went wrong." />);
    expect(screen.getByText("Something went wrong.")).toBeInTheDocument();
  });

  it("exposes role='alert' so screen readers announce it immediately", () => {
    render(<ErrorBanner message="Fetch failed." />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("renders a retry button when onRetry is provided", () => {
    render(<ErrorBanner message="Fetch failed." onRetry={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("omits the retry button when onRetry is not provided", () => {
    render(<ErrorBanner message="Fetch failed." />);
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("calls onRetry when the Try again button is clicked", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<ErrorBanner message="Network error." onRetry={onRetry} />);

    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders different messages without mutation", () => {
    const { rerender } = render(<ErrorBanner message="First error." />);
    expect(screen.getByText("First error.")).toBeInTheDocument();

    rerender(<ErrorBanner message="Second error." />);
    expect(screen.getByText("Second error.")).toBeInTheDocument();
    expect(screen.queryByText("First error.")).not.toBeInTheDocument();
  });
});
