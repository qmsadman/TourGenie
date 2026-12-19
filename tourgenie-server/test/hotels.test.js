// Hotels, picking one for a trip, and the destination comparison.
//
// Runs the real app against its own database (…/tourgenie_hoteltest),
// created and dropped per run, so it never touches real data.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { resetTestDatabase } from "./helpers/testDatabase.js";
import { signUp } from "./helpers/accounts.js";
import "dotenv/config";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET ||= "test-secret-for-the-hotel-suite";
// Live rates must never be fetched from a test run.
delete process.env.STAYAPI_KEY;

let server;
let base;
let owner;
let stranger;
let tripId;
let coxHotels;

async function call(method, path, body, token) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

before(async () => {
  const uri = process.env.MONGODB_URI;
  assert.ok(uri, "MONGODB_URI must be set to run these tests");
  await mongoose.connect(uri.replace(/\/([^/?]+)(\?|$)/, "/tourgenie_hoteltest$2"));
  assert.equal(mongoose.connection.name, "tourgenie_hoteltest");
  await resetTestDatabase();

  const { default: Destination } = await import("../src/models/Destination.js");
  const { default: Hotel } = await import("../src/models/Hotel.js");
  const { default: Attraction } = await import("../src/models/Attraction.js");
  const { destinations, hotels, attractions } = await import("../src/seed/data/catalog.js");

  const cox = await Destination.create(destinations.find((d) => d.slug === "coxs-bazar"));
  const sajek = await Destination.create(destinations.find((d) => d.slug === "sajek-valley"));
  const idFor = { "coxs-bazar": cox._id, "sajek-valley": sajek._id };

  const pick = (rows) =>
    rows
      .filter((r) => idFor[r.destination_slug])
      .map(({ destination_slug, ...r }) => ({ ...r, destination_id: idFor[destination_slug] }));
  await Hotel.create(pick(hotels));
  await Attraction.create(pick(attractions));
  coxHotels = await Hotel.find({ destination_id: cox._id }).lean();
  assert.ok(coxHotels.length >= 2, "the catalogue should have Cox's Bazar hotels");

  const { default: app } = await import("../src/app.js");
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  owner = await signUp(call, { name: "Owner", email: "owner@example.com", password: "secret1" });
  stranger = await signUp(call, { name: "Other", email: "other@example.com", password: "secret1" });

  const { default: Trip } = await import("../src/models/Trip.js");
  const start = new Date(Date.UTC(2027, 0, 10));
  const trip = await Trip.create({
    user_id: owner.user.id,
    origin: "Dhaka",
    destination: "Cox's Bazar",
    destination_id: cox._id,
    start_date: start,
    end_date: new Date(Date.UTC(2027, 0, 12)),
    travelers: 2,
    budget: 30000,
  });
  tripId = String(trip._id);
});

after(async () => {
  // Index builds run in the background; dropping before they finish lets them
  // recreate the database afterwards.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  server?.close();
});

test("hotels are listed for a city, cheapest first when asked", async () => {
  const { status, body } = await call("GET", `/hotels?city=${encodeURIComponent("Cox's Bazar")}&sort=price`);
  assert.equal(status, 200);
  assert.equal(body.source, "seeded");
  assert.equal(body.hotels.length, coxHotels.length);
  const prices = body.hotels.map((h) => h.price_per_night);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));

  const capped = await call("GET", `/hotels?city=${encodeURIComponent("Cox's Bazar")}&maxPrice=${prices[0]}`);
  assert.ok(capped.body.hotels.every((h) => h.price_per_night <= prices[0]));
});

test("picking a hotel is saved on the trip, and only by its owner", async () => {
  const hotel = coxHotels[0];
  assert.equal((await call("POST", `/hotels/${hotel._id}/select`, { trip_id: tripId }, stranger.token)).status, 404);
  assert.equal((await call("POST", `/hotels/${hotel._id}/select`, { trip_id: tripId })).status, 401);

  const { status, body } = await call("POST", `/hotels/${hotel._id}/select`, { trip_id: tripId }, owner.token);
  assert.equal(status, 200);
  assert.equal(body.trip.hotel_id.name, hotel.name);
});

test("the chosen hotel appears in the itinerary as a check-in and a priced check-out", async () => {
  const hotel = coxHotels[0];
  const items = [1, 2, 3].map((day) => ({ day, time: "10:00", activity: `Day ${day} walk`, location: "Beach", category: "sightseeing" }));
  const saved = await call("POST", `/trips/${tripId}/itinerary`, { items }, owner.token);
  assert.equal(saved.status, 201);

  const checkIn = saved.body.items.find((i) => i.category === "checkin");
  const checkOut = saved.body.items.find((i) => i.category === "checkout");
  assert.ok(checkIn && checkOut, "both stay rows are added");
  assert.ok(checkIn.activity.includes(hotel.name));
  assert.ok(checkOut.activity.includes(hotel.name));
  assert.equal(checkIn.est_cost, 0);
  // Two nights, one room for two travellers.
  assert.equal(checkOut.est_cost, hotel.price_per_night * 2);
});

test("destinations compare side by side, in the order asked", async () => {
  const { status, body } = await call("GET", "/destinations/compare?slugs=sajek-valley,coxs-bazar");
  assert.equal(status, 200);
  assert.deepEqual(body.columns.map((c) => c.destination.slug), ["sajek-valley", "coxs-bazar"]);

  const cox = body.columns[1];
  assert.equal(cox.hotels.count, coxHotels.length);
  assert.equal(cox.hotels.min_price, Math.min(...coxHotels.map((h) => h.price_per_night)));
  assert.ok(cox.attractions.count > 0);
  assert.ok(cox.attractions.top.length <= 3);

  assert.equal((await call("GET", "/destinations/compare")).status, 400);
  assert.equal((await call("GET", "/destinations/compare?slugs=nowhere")).status, 404);
});
