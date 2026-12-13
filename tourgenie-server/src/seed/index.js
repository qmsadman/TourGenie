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
import Attraction from "../models/Attraction.js";
import Hotel from "../models/Hotel.js";
import Airport from "../models/Airport.js";
import FlightOption from "../models/FlightOption.js";
import Route from "../models/Route.js";
import CarbonFactor from "../models/CarbonFactor.js";
import NearbyService from "../models/NearbyService.js";
import PackingTemplate from "../models/PackingTemplate.js";
import CommunityPost from "../models/CommunityPost.js";
import Review from "../models/Review.js";
import AppSetting from "../models/AppSetting.js";
import { packingTemplates } from "./data/packingTemplates.js";
import { namedServices, generateAreaServices } from "./data/nearbyServices.js";
import {
  users as demoUsers,
  communityPosts as demoPosts,
  reviews as demoReviews,
  DEMO_PASSWORD,
  ADMIN_PASSWORD,
} from "./data/demoContent.js";
import { chatIntents } from "./data/chatIntents.js";
import { buildClimateNormals, buildDailyForecasts } from "./generators/weather.js";
import { countries } from "./data/countries.js";
import { destinations, attractions, airports, flightOptions, routes, hotels, transportOptions } from "./data/catalog.js";
import TransportOption from "../models/TransportOption.js";
import NotificationTemplate from "../models/NotificationTemplate.js";
import Translation from "../models/Translation.js";
import { notificationTemplates } from "./data/notificationTemplates.js";
import { translations } from "./data/translations.js";
import { destinationImages, attractionImages, hotelImages } from "./data/placeImages.js";
import {
  buildCostBenchmarks,
  carbonFactors,
  exchangeRates,
  expenseCategories,
  interestTags,
  appSettings,
} from "./data/reference.js";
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
  // Settings are inserted once and never overwritten: after the first seed
  // they belong to whoever runs the admin console.
  let settingCount = 0;
  for (const setting of appSettings) {
    const result = await AppSetting.updateOne({ key: setting.key }, { $setOnInsert: setting }, { upsert: true });
    settingCount += result.upsertedCount;
  }
  console.log(`App settings:   ${appSettings.length} (${settingCount} new)`);
  const destinationCount = await upsertAll(
    Destination,
    destinations.map((d) => {
      const doc = toDestinationDoc(d);
      // Photographs uploaded by `npm run images:upload` win over the catalogue's.
      return destinationImages[d.slug] ? { ...doc, hero_image: destinationImages[d.slug] } : doc;
    }),
    "slug",
  );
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

  await seedTravelCatalog();
  await seedTransportAndMessages();
  await seedWeather();
}

// FR-08 / FR-22 — intercity buses, trains and launches; FR-18 — the
// notification templates; FR-17 — the interface string tables. Transport is
// upserted by its service code, because bookings point at it by id.
async function seedTransportAndMessages() {
  const destByName = new Map(
    (await Destination.find({}, "name").lean()).map((d) => [d.name.toLowerCase(), d._id]),
  );
  const transportRows = transportOptions.map((t) => ({
    ...t,
    currency: t.currency || "BDT",
    from_destination_id: destByName.get(t.from_city.toLowerCase()) || null,
    to_destination_id: destByName.get(t.to_city.toLowerCase()) || null,
  }));
  const transportCount = await upsertAll(TransportOption, transportRows, "code");
  const templateCount = await upsertAll(NotificationTemplate, notificationTemplates, "code");
  const languageCount = await upsertAll(Translation, translations, "lang");

  console.log(`Transport:      ${transportOptions.length} (${transportCount} written)`);
  console.log(`Notification templates: ${notificationTemplates.length} (${templateCount} written)`);
  console.log(`Languages:      ${translations.length} (${languageCount} written)`);
}

// FR-04 / FR-05 / FR-06 — what the itinerary planner, flight search and route
// map read: attractions, airports, seeded flight schedules, city-to-city
// routes and carbon factors.
//
// Attractions are upserted by slug, because itinerary items point at them by
// id and a reseed must not orphan a saved plan. Flight schedules and routes
// carry no stable key of their own and nothing points at them, so they are
// replaced wholesale.
async function seedTravelCatalog() {
  const destBySlug = new Map(
    (await Destination.find({}, "slug").lean()).map((d) => [d.slug, d._id]),
  );

  const attractionRows = attractions.map(({ destination_slug, ...a }) => ({
    ...a,
    currency: a.currency || "BDT",
    destination_id: destBySlug.get(destination_slug) || null,
    image_url: attractionImages[a.slug] || a.image_url || null,
    is_free: a.is_free ?? a.entry_fee === 0,
    ...(Number.isFinite(a.lat_lng?.lat) && Number.isFinite(a.lat_lng?.lng)
      ? { location: { type: "Point", coordinates: [a.lat_lng.lng, a.lat_lng.lat] } }
      : {}),
  }));
  const attractionCount = await upsertAll(Attraction, attractionRows, "slug");
  const attractionBySlug = new Map(
    (await Attraction.find({}, "slug").lean()).filter((a) => a.slug).map((a) => [a.slug, a._id]),
  );

  // Hotels are upserted by slug for the same reason as attractions: a trip
  // that picked one keeps pointing at it across a reseed.
  const hotelRows = hotels.map(({ destination_slug, ...h }) => ({
    ...h,
    destination_id: destBySlug.get(destination_slug) || null,
    image_url: hotelImages[h.slug] || h.image_url || null,
    ...(Number.isFinite(h.lat_lng?.lat) && Number.isFinite(h.lat_lng?.lng)
      ? { location: { type: "Point", coordinates: [h.lat_lng.lng, h.lat_lng.lat] } }
      : {}),
  }));
  const hotelCount = await upsertAll(Hotel, hotelRows, "slug");

  // bulkWrite skips the pre-validate hook that mirrors lat_lng into the
  // GeoJSON point, so attractions, hotels and airports get it filled in here.
  const airportRows = airports.map(({ destination_slug, ...a }) => ({
    ...a,
    destination_id: destination_slug ? destBySlug.get(destination_slug) || null : null,
    ...(Number.isFinite(a.lat_lng?.lat) && Number.isFinite(a.lat_lng?.lng)
      ? { location: { type: "Point", coordinates: [a.lat_lng.lng, a.lat_lng.lat] } }
      : {}),
  }));
  const airportCount = await upsertAll(Airport, airportRows, "iata");

  await FlightOption.deleteMany({});
  await FlightOption.insertMany(flightOptions);

  await Route.deleteMany({});
  await Route.insertMany(
    routes.map((r) => {
      const end = (point) => ({
        name: point.name,
        kind: point.kind,
        ref_id: (point.slug && (destBySlug.get(point.slug) || attractionBySlug.get(point.slug))) || null,
        lat_lng: point.lat_lng,
        location: point.lat_lng ? { type: "Point", coordinates: [point.lat_lng.lng, point.lat_lng.lat] } : undefined,
      });
      return { ...r, from: end(r.from), to: end(r.to), geometry: { type: "LineString", coordinates: r.geometry } };
    }),
  );

  const carbonCount = await upsertAll(CarbonFactor, carbonFactors, "mode");
  await Promise.all([Attraction.syncIndexes(), Hotel.syncIndexes(), Airport.syncIndexes(), Route.syncIndexes()]);

  console.log(`Attractions:    ${attractions.length} (${attractionCount} written)`);
  console.log(`Hotels:         ${hotels.length} (${hotelCount} written)`);
  console.log(`Airports:       ${airports.length} (${airportCount} written)`);
  console.log(`Flight schedules: ${flightOptions.length}`);
  console.log(`Routes:         ${routes.length} with polylines and turn-by-turn legs`);
  console.log(`Carbon factors: ${carbonFactors.length} (${carbonCount} written)`);

  // Packing templates are upserted by code. Nearby services carry no stable
  // key and nothing points at them, so they are replaced wholesale: the named
  // ones from the catalogue, plus a generated set for every destination the
  // catalogue has no named services for.
  const packingCount = await upsertAll(PackingTemplate, packingTemplates, "code");
  const covered = new Set(namedServices.map((n) => n.destination_slug));
  const seededDestinations = await Destination.find({}, "slug name lat_lng").lean();
  const serviceRows = [
    ...namedServices,
    ...seededDestinations.filter((d) => !covered.has(d.slug)).flatMap(generateAreaServices),
  ].map(({ destination_slug, ...n }) => ({
    ...n,
    destination_id: destBySlug.get(destination_slug) || null,
    ...(Number.isFinite(n.lat_lng?.lat) && Number.isFinite(n.lat_lng?.lng)
      ? { location: { type: "Point", coordinates: [n.lat_lng.lng, n.lat_lng.lat] } }
      : {}),
  }));
  await NearbyService.deleteMany({});
  await NearbyService.insertMany(serviceRows);

  console.log(`Packing templates: ${packingTemplates.length} (${packingCount} written)`);
  console.log(`Nearby services: ${serviceRows.length}`);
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

  await seedCommunity();
  await seedStaff();
}

// The demo staff account, so the admin console can be tried straight away.
// Created once with the demo password; a changed password is left alone.
async function seedStaff() {
  const staff = demoUsers.filter((u) => u.role !== "traveler");
  for (const u of staff) {
    await User.updateOne(
      { email: u.email },
      {
        $setOnInsert: {
          name: u.name,
          email: u.email,
          password_hash: await bcrypt.hash(ADMIN_PASSWORD, 10),
          role: u.role,
          email_verified: true,
          is_active: true,
          country: "Bangladesh",
          country_code: "BD",
        },
      },
      { upsert: true },
    );
  }
  console.log(`Staff:          ${staff.map((u) => `${u.email} (${u.role})`).join(", ")}`);
}

const DAY_MS = 86400000;
const daysAgo = (n) => new Date(Date.now() - n * DAY_MS);

// The travellers who wrote the demo posts and reviews, then the posts and
// reviews themselves. Staff accounts are left to the admin seed. Rerunning
// replaces these users' posts and reviews rather than duplicating them.
async function seedCommunity() {
  const travellers = demoUsers.filter((u) => u.role === "traveler");
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const idByEmail = new Map();
  for (const u of travellers) {
    const user = await User.findOneAndUpdate(
      { email: u.email },
      {
        $setOnInsert: {
          name: u.name,
          email: u.email,
          password_hash: passwordHash,
          role: "traveler",
          email_verified: Boolean(u.email_verified),
          country: u.country || "Bangladesh",
          country_code: u.country === "Thailand" ? "TH" : "BD",
          is_active: u.is_active !== false,
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
    idByEmail.set(u.email, user._id);
  }
  const authorIds = [...idByEmail.values()];

  const destinationByName = new Map(
    (await Destination.find({}, "name").lean()).map((d) => [d.name.toLowerCase(), d._id]),
  );
  await CommunityPost.deleteMany({ user_id: { $in: authorIds } });
  const posts = demoPosts
    .filter((p) => idByEmail.has(p.user_email))
    .map(({ user_email, days_ago, ...p }) => ({
      ...p,
      user_id: idByEmail.get(user_email),
      destination_id: destinationByName.get(p.place.toLowerCase()) || null,
      created_at: daysAgo(days_ago),
      moderation_status: "approved",
    }));
  await CommunityPost.insertMany(posts);

  const attractionBySlug = new Map(
    (await Attraction.find({}, "slug").lean()).filter((a) => a.slug).map((a) => [a.slug, a._id]),
  );
  await Review.deleteMany({ user_id: { $in: authorIds } });
  const reviews = demoReviews
    .filter((r) => idByEmail.has(r.user_email) && attractionBySlug.has(r.attraction_slug))
    .map(({ user_email, attraction_slug, days_ago, ...r }) => ({
      ...r,
      user_id: idByEmail.get(user_email),
      attraction_id: attractionBySlug.get(attraction_slug),
      created_at: daysAgo(days_ago),
      moderation_status: "approved",
    }));
  await Review.insertMany(reviews);

  console.log(`Community:      ${travellers.length} travellers, ${posts.length} posts, ${reviews.length} reviews`);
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
