// Which cities a trip covers and how many nights it spends in each. The
// Itinerary and Budget pages both read this, so the rule is tested here once.
import { describe, expect, it } from "vitest";
import { cityStays, nightsByCity } from "./tripCities";

const item = (day, city, time = "09:00") => ({ day, city, time });

describe("cityStays", () => {
  it("sleeps in the city where each day ends, and the last day is a night nowhere", () => {
    const items = [item(1, "Dhaka"), item(1, "Cox's Bazar", "18:00"), item(2, "Cox's Bazar"), item(3, "Cox's Bazar")];

    expect(cityStays(items)).toEqual([{ city: "Cox's Bazar", firstDay: 1, lastDay: 3, nights: 2 }]);
  });

  it("lists a multi-city route in visit order", () => {
    const items = [item(1, "Bangkok"), item(2, "Bangkok"), item(3, "Phuket"), item(4, "Phuket"), item(5, "Phuket")];

    expect(cityStays(items).map((s) => [s.city, s.nights])).toEqual([
      ["Bangkok", 2],
      ["Phuket", 2],
    ]);
  });

  it("keeps a city passed through on the final day, with no nights", () => {
    const items = [item(1, "Sylhet"), item(2, "Sylhet"), item(3, "Dhaka")];

    expect(cityStays(items).find((s) => s.city === "Dhaka")).toEqual({
      city: "Dhaka",
      firstDay: 3,
      lastDay: 3,
      nights: 0,
    });
  });

  it("ignores items without a city and does not depend on input order", () => {
    const items = [item(2, "Bandarban"), item(1, null), item(1, "Bandarban"), item(3, "Bandarban")];

    expect(nightsByCity(items)).toEqual({ Bandarban: 2 });
  });

  it("returns nothing for an empty plan", () => {
    expect(cityStays([])).toEqual([]);
    expect(nightsByCity([])).toEqual({});
  });
});
