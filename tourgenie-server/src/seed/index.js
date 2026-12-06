// npm run seed
//
// Loads the reference catalogue (countries, destinations, interest tags) and
// the demo account. Every write is an upsert on a stable key — country code,
// destination slug, tag code, email — so the seed can be run again at any
// time without duplicating rows or touching accounts people created.
//
// Flags:
//   --catalog-only   reference data only, no demo account or trip
//   --demo-only      demo account and trip only
//   --weather-only   refresh the climate normals and the forecast window only
import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { connectDB } from "../config/db.js";
import Country from "../models/Country.js";
import Destination from "../models/Destination.js";
import InterestTag from "../models/InterestTag.js";
import User from "../models/User.js";
import Trip from "../models/Trip.js";
import CostBenchmark from "../models/CostBenchmark.js";
import ExchangeRate from "../models/ExchangeRate.js";
import ExpenseCategory from "../models/ExpenseCategory.js";
import ClimateNormal from "../models/ClimateNormal.js";
import WeatherForecast from "../models/WeatherForecast.js";
import ChatIntent from "../models/ChatIntent.js";
import { chatIntents } from "./data/chatIntents.js";
import { buildClimateNormals, buildDailyForecasts } from "./generators/weather.js";
import { countries } from "./data/countries.js";
import { destinations } from "./data/catalog.js";
import { buildCostBenchmarks, exchangeRates, expenseCategories, interestTags } from "./data/reference.js";
import { validateCatalog } from "./validateCatalog.js";

const args = new Set(process.argv.slice(2));
const catalogOnly = args.has("--catalog-only");
const demoOnly = args.has("--demo-only");
const weatherOnly = args.has("--weather-only");

// How far ahead the generated forecast reaches. Trips planned beyond it fall
// back to the monthly climate normals.
const FORECAST_DAYS = 180;

const demoEmail = "moontashir@tourgenie.ai";
const demoPassword = "Traveler123!";

// Upsert by key, without replacing the whole document: a row an admin has
// soft-deleted keeps its deleted_at, and nothing the seed doesn't own is lost.
async function upsertAll(Model, rows, key) {
  if (rows.length === 0) return 0;
  const result = await Model.bulkWrite(
    rows.map((row) => ({
      updateOne: {
        filter: { [key]: row[key] },
        update: { $set: row },
        upsert: true,
      },
    })),
    { ordered: false },
  );
  return result.upsertedCount + result.modifiedCount;
}

function toDestinationDoc(row) {
  const country = countries.find((c) => c.code === (row.country_code || "BD"));
  const doc = {
    ...row,
    country: row.country || country?.name || "Bangladesh",
    country_code: row.country_code || "BD",
  };
  // bulkWrite skips the pre-validate hook that normally mirrors lat_lng into
  // the GeoJSON point, so it is filled in here.
  if (Number.isFinite(row.lat_lng?.lat) && Number.isFinite(row.lat_lng?.lng)) {
    doc.location = { type: "Point", coordinates: [row.lat_lng.lng, row.lat_lng.lat] };
  }
  return doc;
}

async function seedCatalog() {
  // Refuse to write a catalogue that doesn't hang together.
  validateCatalog();

  const countryCount = await upsertAll(Country, countries, "code");
  const tagCount = await upsertAll(InterestTag, interestTags, "code");
  const destinationCount = await upsertAll(Destination, destinations.map(toDestinationDoc), "slug");
  await Promise.all([Country.syncIndexes(), InterestTag.syncIndexes(), Destination.syncIndexes()]);

  console.log(`Countries:      ${countries.length} (${countryCount} written)`);
  console.log(`Interest tags:  ${interestTags.length} (${tagCount} written)`);
  console.log(`Destinations:   ${destinations.length} (${destinationCount} written)`);

  // What trip estimates are priced with: a per-person daily cost for each
  // destination at three tiers, the budget categories, and exchange rates.
  const seeded = await Destination.find({ slug: { $in: destinations.map((d) => d.slug) } }).lean();
  const benchmarks = seeded.flatMap((d) =>
    buildCostBenchmarks(d).map(({ destination_slug, ...b }) => ({ ...b, destination_id: d._id })),
  );
  if (benchmarks.length) {
    await CostBenchmark.bulkWrite(
      benchmarks.map((b) => ({
        updateOne: {
          filter: { destination_id: b.destination_id, tier: b.tier },
          update: { $set: b },
          upsert: true,
        },
      })),
      { ordered: false },
    );
  }
  const categoryCount = await upsertAll(ExpenseCategory, expenseCategories, "code");
  const rateCount = await upsertAll(ExchangeRate, exchangeRates, "currency");

  console.log(`Cost benchmarks: ${benchmarks.length} (3 tiers per destination)`);
  console.log(`Expense categories: ${expenseCategories.length} (${categoryCount} written)`);
  console.log(`Exchange rates: ${exchangeRates.length} (${rateCount} written)`);

  // FR-05 — the chat assistant's intents and quick-action chips.
  const intentCount = await upsertAll(ChatIntent, chatIntents, "code");
  console.log(`Chat intents:   ${chatIntents.length} (${intentCount} written)`);

  await seedWeather();
}

// FR-11 — monthly climate normals per destination, and a rolling daily
// forecast window generated from them. Deterministic, so a reseed gives the
// same weather for the same dates.
async function seedWeather() {
  const seeded = await Destination.find({ is_active: true }).lean();
  const normals = seeded.flatMap((d) => buildClimateNormals(d));
  const forecasts = seeded.flatMap((d) => buildDailyForecasts(d, { days: FORECAST_DAYS }));

  const upsert = (Model, rows, keyOf) =>
    rows.length
      ? Model.bulkWrite(
          rows.map((row) => ({ updateOne: { filter: keyOf(row), update: { $set: row }, upsert: true } })),
          { ordered: false },
        )
      : null;
  await upsert(ClimateNormal, normals, (n) => ({ destination_id: n.destination_id, month: n.month }));
  await upsert(WeatherForecast, forecasts, (f) => ({ destination_id: f.destination_id, date: f.date }));

  // Days that have slipped into the past are no use to anyone planning a trip.
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const { deletedCount } = await WeatherForecast.deleteMany({ date: { $lt: today } });
  await Promise.all([ClimateNormal.syncIndexes(), WeatherForecast.syncIndexes()]);

  console.log(`Climate normals: ${normals.length} (12 months for ${normals.length / 12} destinations)`);
  console.log(`Forecast days:  ${forecasts.length} (${FORECAST_DAYS} days ahead, ${deletedCount} past days removed)`);
}

async function seedDemo() {
  const user = await User.findOneAndUpdate(
    { email: demoEmail },
    {
      $set: {
        name: "Moontashir Azim",
        email: demoEmail,
        password_hash: await bcrypt.hash(demoPassword, 10),
        role: "traveler",
        is_active: true,
        email_verified: true,
        country: "Bangladesh",
        country_code: "BD",
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );

  const startDate = new Date();
  startDate.setDate(startDate.getDate() + 4);
  const endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + 3);

  await Trip.findOneAndUpdate(
    { user_id: user._id, title: "Cox's Bazar weekend" },
    {
      $set: {
        origin: "Dhaka",
        destination: "Cox's Bazar",
        start_date: startDate,
        end_date: endDate,
        travelers: 2,
        budget: 20000,
        status: "planned",
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );

  console.log(`Demo account:   ${demoEmail}`);
  console.log("Demo trip:      Cox's Bazar weekend");
}

try {
  await connectDB();
  if (weatherOnly) await seedWeather();
  else {
    if (!demoOnly) await seedCatalog();
    if (!catalogOnly) await seedDemo();
  }
  console.log("Seed complete.");
} catch (error) {
  console.error("Could not seed the database:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
