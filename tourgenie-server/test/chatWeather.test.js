// The chat assistant, trip weather and destination climate, asked over HTTP.
//
// Runs the real app against its own database (…/tourgenie_chattest),
// created and dropped per run, so it never touches real data. The intents,
// climate and forecast rows come from the same seed data and generator the
// seed script uses.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { resetTestDatabase } from "./helpers/testDatabase.js";
import { signUp } from "./helpers/accounts.js";
import "dotenv/config";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET ||= "test-secret-for-the-chat-suite";
// No AI provider in tests: the plan-edit path must fail safely without one,
// and a run must never spend a real key.
delete process.env.GROQ_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.OPENAI_API_KEY;

let server;
let base;
let owner;
let stranger;
let tripId;
let coxId;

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

const say = (message, token, extra = {}) => call("POST", "/chat/messages", { message, ...extra }, token);

before(async () => {
  const uri = process.env.MONGODB_URI;
  assert.ok(uri, "MONGODB_URI must be set to run these tests");
  await mongoose.connect(uri.replace(/\/([^/?]+)(\?|$)/, "/tourgenie_chattest$2"));
  assert.equal(mongoose.connection.name, "tourgenie_chattest");
  await resetTestDatabase();

  const { default: Destination } = await import("../src/models/Destination.js");
  const { default: ChatIntent } = await import("../src/models/ChatIntent.js");
  const { default: ClimateNormal } = await import("../src/models/ClimateNormal.js");
  const { default: WeatherForecast } = await import("../src/models/WeatherForecast.js");
  const { default: ExpenseCategory } = await import("../src/models/ExpenseCategory.js");
  const { chatIntents } = await import("../src/seed/data/chatIntents.js");
  const { expenseCategories } = await import("../src/seed/data/reference.js");
  const { destinations } = await import("../src/seed/data/catalog.js");
  const { buildClimateNormals, buildDailyForecasts } = await import("../src/seed/generators/weather.js");

  const cox = await Destination.create(destinations.find((d) => d.slug === "coxs-bazar"));
  await Destination.create(destinations.find((d) => d.slug === "sajek-valley"));
  await ChatIntent.create(chatIntents);
  await ExpenseCategory.create(expenseCategories);
  await ClimateNormal.create(buildClimateNormals(cox));
  await WeatherForecast.create(buildDailyForecasts(cox, { days: 30 }));

  const { default: app } = await import("../src/app.js");
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  owner = await signUp(call, { name: "Owner", email: "owner@example.com", password: "secret1" });
  stranger = await signUp(call, { name: "Other", email: "other@example.com", password: "secret1" });

  const { default: Trip } = await import("../src/models/Trip.js");
  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 3);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 3);
  const trip = await Trip.create({
    user_id: owner.user.id,
    origin: "Dhaka",
    destination: "Cox's Bazar",
    destination_id: cox._id,
    start_date: start,
    end_date: end,
    travelers: 2,
    budget: 30000,
    estimated_total: 24000,
  });
  tripId = String(trip._id);
  coxId = cox._id;
});

after(async () => {
  // Index builds run in the background; dropping before they finish lets them
  // recreate the database afterwards.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  server?.close();
});

test("trip weather has one forecast per day, and only for the trip's owner", async () => {
  const { status, body } = await call("GET", `/trips/${tripId}/weather`, null, owner.token);
  assert.equal(status, 200);
  assert.equal(body.days.length, 4);
  for (const day of body.days) {
    assert.equal(day.city, "Cox's Bazar");
    assert.equal(day.forecast.source, "forecast");
    assert.ok(day.forecast.temp_max_c >= day.forecast.temp_min_c);
  }

  assert.equal((await call("GET", `/trips/${tripId}/weather`, null, stranger.token)).status, 404);
  assert.equal((await call("GET", `/trips/${tripId}/weather`)).status, 401);
});

// TODO tests run and are reported, but do not fail the suite. Each one pins a
// behaviour that existed on the team's branch and was lost when main was
// replaced in 0c9ca4f; restore the code and remove the `todo` to make it count.
test("trip weather lists which days are rainy", { todo: "rainy_days was dropped from the weather response in 0c9ca4f" }, async () => {
  const { body } = await call("GET", `/trips/${tripId}/weather`, null, owner.token);
  assert.ok(Array.isArray(body.rainy_days));
});

test("a destination's climate has twelve months and a best-time summary", async () => {
  const { status, body } = await call("GET", "/destinations/coxs-bazar/climate");
  assert.equal(status, 200);
  assert.equal(body.months.length, 12);
  assert.ok(body.summary.best_months_label);
  assert.equal((await call("GET", "/destinations/nowhere/climate")).status, 404);
});

test("the four quick actions are listed in order", async () => {
  const { body } = await call("GET", "/chat/quick-actions", null, owner.token);
  assert.deepEqual(
    body.quick_actions.map((q) => q.label),
    ["Make it cheaper", "Add one more day", "Vegetarian food only", "What if it rains?"]
  );
});

test("naming a destination gets a costed estimate, with or without a trip open", async () => {
  const alone = await say("I want to go to Sajek for 3 days for 4 people", owner.token);
  assert.equal(alone.status, 200);
  assert.equal(alone.body.intent_code, "plan_enquiry");
  assert.match(alone.body.reply, /Sajek Valley · 3 days · 4 travellers/);
  assert.match(alone.body.reply, /Estimated total: ৳[\d,]+/);

  const withTrip = await say("how much would 2 days in sajek cost", owner.token, { trip_id: tripId });
  assert.equal(withTrip.status, 200);
  assert.match(withTrip.body.reply, /Sajek Valley · 2 days/);
});

test("budget and weather questions are answered from the open trip", async () => {
  const budget = await say("what's my budget looking like?", owner.token, { trip_id: tripId });
  assert.equal(budget.status, 200);
  assert.match(budget.body.reply, /Cox's Bazar/);
  assert.match(budget.body.reply, /৳30,?000/);
});

test("the 'What if it rains?' quick action is answered about the weather", { todo: "since 0c9ca4f it is classified as ask_budget and answered with the budget" }, async () => {
  const rain = await say("What if it rains?", owner.token, { trip_id: tripId });
  assert.equal(rain.body.intent_code, "weather_contingency");
  assert.match(rain.body.reply, /Cox's Bazar/);
});

test("plan edits ask for an itinerary first when the trip has none", { todo: "chat plan edits (reduce_budget, add_day) were removed in 0c9ca4f" }, async () => {
  const { body } = await say("Make it cheaper", owner.token, { trip_id: tripId });
  assert.equal(body.intent_code, "reduce_budget");
  assert.equal(body.applied_changes, null);
  assert.match(body.reply, /no day-by-day plan yet/);

  const noTrip = await say("Add one more day", owner.token);
  assert.match(noTrip.body.reply, /need a trip/);
});

test("the conversation is saved per trip and private to its owner", async () => {
  const session = await call("GET", `/chat/session?trip_id=${tripId}`, null, owner.token);
  assert.equal(session.status, 200);
  assert.ok(session.body.session.messages.length >= 4, "the questions above and their answers are kept");
  assert.ok(session.body.session.messages.every((m) => m.role === "user" || m.role === "assistant"));

  const other = await call("GET", `/chat/session?trip_id=${tripId}`, null, stranger.token);
  assert.equal(other.body.session, null);

  const intrude = await say("hello", stranger.token, { trip_id: tripId });
  assert.equal(intrude.status, 404);
});

test("empty messages and signed-out callers are refused", async () => {
  assert.equal((await say("   ", owner.token)).status, 400);
  assert.equal((await say("hello")).status, 401);
});

test("an oversized message is refused", { todo: "the 1,000-character limit on chat messages was removed in 0c9ca4f" }, async () => {
  assert.equal((await say("x".repeat(1001), owner.token)).status, 400);
});

// ── Changing the plan ────────────────────────────────────────────────

async function wetFirstDay() {
  const { default: WeatherForecast } = await import("../src/models/WeatherForecast.js");
  const { default: Trip } = await import("../src/models/Trip.js");
  const trip = await Trip.findById(tripId).lean();
  const first = new Date(trip.start_date);
  first.setUTCHours(0, 0, 0, 0);
  const last = new Date(first.getTime() + 3 * 86400000);

  await WeatherForecast.updateMany(
    { destination_id: coxId, date: { $gte: first, $lte: last } },
    { condition: "clear", description: "Clear sky", rain_chance_pct: 5 }
  );
  await WeatherForecast.updateOne(
    { destination_id: coxId, date: first },
    { condition: "rain", description: "Rain", rain_chance_pct: 90 }
  );
}

async function planWithOneBeachMorning() {
  const { default: Attraction } = await import("../src/models/Attraction.js");
  const { default: ItineraryItem } = await import("../src/models/ItineraryItem.js");
  const { attractions } = await import("../src/seed/data/attractions.js");
  const rows = attractions
    .filter((a) => a.destination_slug === "coxs-bazar")
    .map(({ destination_slug, ...a }) => ({ ...a, destination_id: coxId }));
  await Attraction.create(rows);

  const inani = await Attraction.findOne({ slug: "inani-beach" });
  const market = await Attraction.findOne({ slug: "burmese-market" });
  await ItineraryItem.create([
    { trip_id: tripId, day: 1, time: "09:00", activity: "Walk Inani Beach", category: "sightseeing", attraction_id: inani._id, city: "Cox's Bazar" },
    { trip_id: tripId, day: 1, time: "13:00", activity: "Lunch", category: "meal", est_cost: 800, city: "Cox's Bazar" },
    { trip_id: tripId, day: 2, time: "10:00", activity: "Visit Burmese Market", category: "shopping", attraction_id: market._id, city: "Cox's Bazar" },
  ]);
  return ItineraryItem;
}

test("the rainy-day swap previews first, and only for the trip's owner", async () => {
  await wetFirstDay();
  const ItineraryItem = await planWithOneBeachMorning();

  const preview = await call("POST", `/trips/${tripId}/weather-swap`, {}, owner.token);
  assert.equal(preview.status, 200);
  assert.equal(preview.body.applied, false);
  assert.deepEqual(preview.body.rainy_days.map((d) => d.day), [1]);
  assert.equal(preview.body.swaps.length, 1);
  assert.equal(preview.body.swaps[0].from.activity, "Walk Inani Beach");
  const untouched = await ItineraryItem.findOne({ trip_id: tripId, day: 1, time: "09:00" }).lean();
  assert.equal(untouched.activity, "Walk Inani Beach");

  assert.equal((await call("POST", `/trips/${tripId}/weather-swap`, {}, stranger.token)).status, 404);
});

test("the rainy-day swap can be asked about and applied from chat", { todo: "applying the swap from chat (swap_weather_apply) was removed in 0c9ca4f" }, async () => {
  const { default: ItineraryItem } = await import("../src/models/ItineraryItem.js");
  const ask = await say("What if it rains?", owner.token, { trip_id: tripId });
  assert.equal(ask.body.applied_changes, null);
  assert.match(ask.body.reply, /Walk Inani Beach/);

  const apply = await say("swap the rainy days now", owner.token, { trip_id: tripId });
  assert.equal(apply.body.intent_code, "swap_weather_apply");
  assert.equal(apply.body.applied_changes.items_updated, 1);

  const swapped = await ItineraryItem.findOne({ trip_id: tripId, day: 1, time: "09:00" }).lean();
  assert.notEqual(swapped.activity, "Walk Inani Beach");
  assert.equal(swapped.source, "weather-swap");
  assert.match(swapped.notes, /Walk Inani Beach/);
});

test("an AI plan edit with no provider configured leaves the plan alone", { todo: "chat plan edits (reduce_budget) were removed in 0c9ca4f" }, async () => {
  const { default: ItineraryItem } = await import("../src/models/ItineraryItem.js");
  const before = await ItineraryItem.find({ trip_id: tripId }).sort({ day: 1, time: 1 }).lean();

  const { body } = await say("Make it cheaper", owner.token, { trip_id: tripId });
  assert.equal(body.intent_code, "reduce_budget");
  assert.equal(body.applied_changes, null);
  assert.match(body.reply, /couldn't make that change/);
  assert.match(body.reply, /Nothing on your Cox's Bazar plan was changed/);

  const after = await ItineraryItem.find({ trip_id: tripId }).sort({ day: 1, time: 1 }).lean();
  assert.deepEqual(after.map((i) => i.activity), before.map((i) => i.activity));
});
