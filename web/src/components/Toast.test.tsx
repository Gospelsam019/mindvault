import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Toast } from "./Toast.js";

describe("Toast", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders the message text", () => {
    render(<Toast message="Copied to clipboard!" onDismiss={vi.fn()} />);
    expect(screen.getByText("Copied to clipboard!")).toBeInTheDocument();
  });

  it("exposes role='status' and aria-live='polite' for screen-reader announcements", () => {
    render(<Toast message="Done." onDismiss={vi.fn()} />);
    const toast = screen.getByRole("status");
    expect(toast).toHaveAttribute("aria-live", "polite");
  });

  it("calls onDismiss automatically after the default 2500 ms delay", () => {
    const onDismiss = vi.fn();
    render(<Toast message="Auto-dismiss." onDismiss={onDismiss} />);

    expect(onDismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2500);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("respects a custom duration prop", () => {
    const onDismiss = vi.fn();
    render(<Toast message="Short." onDismiss={onDismiss} duration={1000} />);

    vi.advanceTimersByTime(999);
    expect(onDismiss).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("does not auto-dismiss before the timer fires", () => {
    const onDismiss = vi.fn();
    render(<Toast message="Waiting." onDismiss={onDismiss} duration={5000} />);

    vi.advanceTimersByTime(4999);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("extends duration to at least 8000 ms when a fallbackUrl is supplied", () => {
    const onDismiss = vi.fn();
    render(
      <Toast
        message="Clipboard blocked."
        onDismiss={onDismiss}
        duration={2500}
        fallbackUrl="https://example.com/resource"
      />,
    );

    vi.advanceTimersByTime(2500);
    // Should not have dismissed yet — extended to 8000 ms.
    expect(onDismiss).not.toHaveBeenCalled();

    vi.advanceTimersByTime(5500);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("renders the fallbackUrl in a read-only input with accessible label", () => {
    render(
      <Toast
        message="Clipboard blocked."
        onDismiss={vi.fn()}
        fallbackUrl="https://example.com/resource"
      />,
    );

    const input = screen.getByLabelText("Resource URL");
    expect(input).toHaveAttribute("readonly");
    expect(input).toHaveValue("https://example.com/resource");
  });

  it("does not render the URL input when no fallbackUrl is given", () => {
    render(<Toast message="Done." onDismiss={vi.fn()} />);
    expect(screen.queryByLabelText("Resource URL")).not.toBeInTheDocument();
  });

  it("selects all text in the fallback input on click", async () => {
    vi.useRealTimers(); // userEvent needs real timers for pointer events
    const user = userEvent.setup();

    render(
      <Toast
        message="Clipboard blocked."
        onDismiss={vi.fn()}
        duration={99999}
        fallbackUrl="https://example.com/resource"
      />,
    );

    const input = screen.getByLabelText("Resource URL") as HTMLInputElement;
    const selectSpy = vi.spyOn(input, "select");

    await user.click(input);

    expect(selectSpy).toHaveBeenCalled();
  });

  it("clears the auto-dismiss timer when the message changes", () => {
    const onDismiss = vi.fn();
    const { rerender } = render(<Toast message="First." onDismiss={onDismiss} duration={2500} />);

    vi.advanceTimersByTime(1000);
    // Rerender with a new message — a new timer starts from 0.
    rerender(<Toast message="Second." onDismiss={onDismiss} duration={2500} />);
    vi.advanceTimersByTime(1500);
    // 1000 + 1500 = 2500 total ms but only 1500 since rerender, so not yet dismissed.
    expect(onDismiss).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
