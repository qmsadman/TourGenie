// Unit tests for the trip cost model (FR-09).
//
// Pure functions only: no database, no network. These pin down the rules the
// estimate is built from, so a change to one of them shows up here first
// instead of as a wrong number on the Plan-a-trip form.
import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveBudgetTier,
  nightsFromDays,
  roomsFor,
  vehiclesFor,
  buildBudgetBreakdown,
} from "../../src/services/budgetEstimator.js";

test("resolveBudgetTier: an explicit tier wins over the hotel preference", () => {
  assert.equal(resolveBudgetTier({ budget_tier: "luxury", hotel_preference: "budget" }), "luxury");
  assert.equal(resolveBudgetTier({ budget_tier: " Budget " }), "budget");
});

test("resolveBudgetTier: plain-word hotel preferences map onto tiers", () => {
  assert.equal(resolveBudgetTier({ hotel_preference: "budget" }), "budget");
  assert.equal(resolveBudgetTier({ hotel_preference: "Comfort" }), "mid");
  assert.equal(resolveBudgetTier({ hotel_preference: "luxury" }), "luxury");
});

test("resolveBudgetTier: anything unknown or missing falls back to mid", () => {
  assert.equal(resolveBudgetTier(), "mid");
  assert.equal(resolveBudgetTier({ budget_tier: "platinum" }), "mid");
  assert.equal(resolveBudgetTier({ hotel_preference: "treehouse" }), "mid");
});

test("nightsFromDays: one fewer night than days, never below one", () => {
  assert.equal(nightsFromDays(3), 2);
  assert.equal(nightsFromDays(1), 1);
  assert.equal(nightsFromDays(0), 1);
});

test("roomsFor: two travellers share a room", () => {
  assert.equal(roomsFor(1), 1);
  assert.equal(roomsFor(2), 1);
  assert.equal(roomsFor(3), 2);
  assert.equal(roomsFor(4), 2);
  assert.equal(roomsFor(0), 1, "a party is never smaller than one");
  assert.equal(roomsFor("abc"), 1, "garbage input is treated as one traveller");
});

test("vehiclesFor: three travellers share a local vehicle", () => {
  assert.equal(vehiclesFor(1), 1);
  assert.equal(vehiclesFor(3), 1);
  assert.equal(vehiclesFor(4), 2);
  assert.equal(vehiclesFor(7), 3);
});

const CATEGORIES = [
  { code: "transport", label: "Transport", color: "#111", sort_order: 1 },
  { code: "hotel", label: "Hotel", color: "#222", sort_order: 2 },
  { code: "food", label: "Food", color: "#333", sort_order: 3 },
  { code: "attractions", label: "Attractions", color: "#444", sort_order: 4 },
  { code: "shopping", label: "Shopping", color: "#555", sort_order: 5 },
  { code: "emergency", label: "Emergency", color: "#666", sort_order: 6 },
];

const BENCHMARK = {
  per_person_per_day: {
    accommodation: 1000,
    food: 800,
    local_transport: 300,
    attractions: 200,
    shopping: 100,
    misc: 50,
  },
};

test("buildBudgetBreakdown: a hotel rate is charged per room per night", () => {
  // 4 travellers -> 2 rooms; 3 days -> 2 nights; 2 x 2 x 3000 = 12000.
  const { lines } = buildBudgetBreakdown({
    benchmark: BENCHMARK,
    categories: CATEGORIES,
    days: 3,
    travelers: 4,
    hotelPricePerNight: 3000,
  });
  assert.equal(lines.find((l) => l.category === "hotel").amount, 12000);
});

test("buildBudgetBreakdown: without a hotel, the benchmark is charged per person", () => {
  // 2 nights x 1000 x 4 travellers = 8000.
  const { lines } = buildBudgetBreakdown({ benchmark: BENCHMARK, categories: CATEGORIES, days: 3, travelers: 4 });
  assert.equal(lines.find((l) => l.category === "hotel").amount, 8000);
});

test("buildBudgetBreakdown: intercity fare is per seat both ways, local transport per vehicle", () => {
  // Intercity 500 x 4 seats x 2 ways = 4000; local 300 x 3 days x 2 vehicles = 1800.
  const { lines } = buildBudgetBreakdown({
    benchmark: BENCHMARK,
    categories: CATEGORIES,
    days: 3,
    travelers: 4,
    transportFare: 500,
  });
  assert.equal(lines.find((l) => l.category === "transport").amount, 5800);
});

test("buildBudgetBreakdown: the total is the sum of the lines, in category order", () => {
  const { lines, estimated_total } = buildBudgetBreakdown({
    benchmark: BENCHMARK,
    categories: CATEGORIES,
    days: 2,
    travelers: 1,
    hotelPricePerNight: 2000,
    transportFare: 700,
  });
  assert.equal(estimated_total, lines.reduce((sum, l) => sum + l.amount, 0));
  assert.deepEqual(
    lines.map((l) => l.category),
    ["transport", "hotel", "food", "attractions", "shopping", "emergency"]
  );
  assert.equal(lines[0].label, "Transport");
});

test("buildBudgetBreakdown: zero-cost categories are left out", () => {
  const { lines } = buildBudgetBreakdown({
    benchmark: { per_person_per_day: { food: 500 } },
    categories: CATEGORIES,
    days: 2,
    travelers: 2,
  });
  assert.deepEqual(lines.map((l) => l.category), ["food"]);
  assert.equal(lines[0].amount, 2000);
});
