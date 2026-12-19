// Chart axes abbreviate taka amounts the way they are read in Bangladesh:
// thousand (k), lakh (L) and crore (cr).
import { describe, expect, it } from "vitest";
import { compactBdt } from "./chartTheme";

describe("compactBdt", () => {
  it("leaves small amounts as they are", () => {
    expect(compactBdt(850)).toBe("৳850");
  });

  it("uses k for thousands, L for lakhs and cr for crores", () => {
    expect(compactBdt(48_400)).toBe("৳48k");
    expect(compactBdt(250_000)).toBe("৳2.5L");
    expect(compactBdt(12_000_000)).toBe("৳1.2cr");
  });

  it("treats missing or non-numeric input as zero", () => {
    expect(compactBdt(undefined)).toBe("৳0");
    expect(compactBdt("abc")).toBe("৳0");
  });
});
