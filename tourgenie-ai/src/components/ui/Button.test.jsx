// The app's one button component: every call to action goes through it.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Button from "./Button";

describe("Button", () => {
  it("renders a type=button by default, so it never submits a form by accident", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("type", "button");
  });

  it("calls onClick when pressed", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Plan trip</Button>);

    await userEvent.click(screen.getByRole("button", { name: "Plan trip" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("is disabled and busy while loading, and ignores clicks", async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Generating
      </Button>
    );
    const button = screen.getByRole("button", { name: "Generating" });

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("renders as a link when asked, marking it aria-disabled instead of disabled", () => {
    render(
      <Button as="a" href="/plan" disabled>
        Go
      </Button>
    );
    const link = screen.getByText("Go").closest("a");

    expect(link).toHaveAttribute("href", "/plan");
    expect(link).toHaveAttribute("aria-disabled", "true");
    expect(link).not.toHaveAttribute("type");
  });
});
