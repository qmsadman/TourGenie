// FR-05 — AI Chat Assistant, answered from the database.
//
// Every message is matched against ChatIntent (regex first, then a keyword
// fallback). Questions are answered from the matched intent's template,
// filled with the open trip's own figures: its budget and spending, its
// forecast, and an estimate for any destination the traveller names. No AI
// provider is needed, so the assistant works with zero keys configured.
//
// Intents that would rewrite the day-by-day plan are recognised, but the
// assistant says plainly that it can't make those edits from chat yet,
// instead of pretending it did.
import mongoose from "mongoose";
import ChatSession from "../models/ChatSession.js";
import ChatIntent from "../models/ChatIntent.js";
import Destination from "../models/Destination.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { findTripForUser, VIEW } from "../services/tripAccess.js";
import { estimateTripBudget } from "../services/budgetEstimator.js";
import { resolveTripDays, rainyDays, tripLength } from "../services/tripWeather.js";
import { buildBudgetSummary } from "./expenseController.js";

const PLAN_EDITING_ACTIONS = new Set([
  "reduce_budget",
  "increase_budget",
  "add_day",
  "remove_day",
  "filter_food",
  "reorder_day",
  "add_activity",
]);

const MAX_MESSAGE_LENGTH = 1000;

const taka = (n) => `৳${Math.round(Number(n) || 0).toLocaleString("en-US")}`;

function fillTemplate(template, vars) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => (vars[key] !== undefined && vars[key] !== null ? vars[key] : ""));
}

async function matchIntent(message) {
  const intents = await ChatIntent.find({ is_active: true }).sort({ priority: -1 }).lean();

  for (const intent of intents) {
    for (const pattern of intent.patterns || []) {
      let regex;
      try {
        regex = new RegExp(pattern, "i");
      } catch {
        continue; // a malformed seeded pattern shouldn't break matching
      }
      if (regex.test(message)) return intent;
    }
  }

  const lower = message.toLowerCase();
  for (const intent of intents) {
    if ((intent.keywords || []).some((k) => lower.includes(k.toLowerCase()))) return intent;
  }

  return intents.find((i) => i.code === "fallback") || intents[intents.length - 1] || null;
}

// ── "3 days in Sajek for 4 people" ───────────────────────────────────

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Strips apostrophes so "Coxs Bazar" and "Cox's Bazar" both match.
const plain = (s) => String(s || "").toLowerCase().replace(/['’]/g, "");

/** The catalogue destination the message names, preferring the longest match. */
async function findNamedDestination(message) {
  const text = plain(message);
  const destinations = await Destination.find({ is_active: true })
    .select("slug name aliases country country_code avg_daily_cost recommended_days is_international")
    .lean();

  let best = null;
  for (const d of destinations) {
    for (const name of [d.name, ...(d.aliases || [])]) {
      const n = plain(name);
      if (n.length < 3) continue;
      if (new RegExp(`\\b${escapeRegex(n)}\\b`).test(text) && (!best || n.length > best.length)) {
        best = { destination: d, length: n.length };
      }
    }
  }
  return { destination: best?.destination || null, known: destinations };
}

export function parseTripQuery(message) {
  const days = message.match(/(\d{1,2})\s*-?\s*(day|days|night|nights)\b/i);
  const people =
    message.match(/(\d{1,2})\s*(people|persons?|travell?ers?|adults|pax|friends|of us)\b/i) ||
    message.match(/\bfor\s+(\d{1,2})\b(?!\s*(day|night))/i);
  let tier = "mid";
  if (/\b(luxury|luxurious|premium|5[- ]?star|upscale)\b/i.test(message)) tier = "luxury";
  else if (/\b(cheap|budget|backpack\w*|low[- ]cost|affordable)\b/i.test(message)) tier = "budget";

  const nights = days && /night/i.test(days[2]);
  return {
    days: days ? Math.min(30, Number(days[1]) + (nights ? 1 : 0)) : null,
    travelers: people ? Math.min(20, Math.max(1, Number(people[1]))) : 1,
    tier,
  };
}

async function planEnquiry(message, trip, explicit) {
  const { destination, known } = await findNamedDestination(message);

  if (!destination) {
    // Not a cost question at all: leave the matched intent alone.
    if (!explicit) return null;
    // "How much will this cost?" with a trip open is a question about that
    // trip, so it goes to the budget answer instead.
    if (trip) return { delegateTo: "ask_budget" };
    const examples = known
      .filter((d) => d.country_code === "BD")
      .slice(0, 4)
      .map((d) => d.name)
      .join(", ");
    return {
      reply:
        "Tell me where you're thinking of going and I'll work out what it costs — " +
        `something like "3 days in Cox's Bazar for 2 people". I have figures for ${known.length} destinations, including ${examples}.`,
    };
  }

  // Naming the trip that's already open is a question about that trip.
  if (!explicit && trip && plain(trip.destination) === plain(destination.name)) return null;

  const parsed = parseTripQuery(message);
  const days = parsed.days || destination.recommended_days || 3;
  const estimate = await estimateTripBudget({
    destinations: [destination],
    days,
    travelers: parsed.travelers,
    tier: parsed.tier,
  });

  const tierLabel = { budget: "budget", mid: "mid-range", luxury: "luxury" }[parsed.tier];
  const who = parsed.travelers === 1 ? "1 person" : `${parsed.travelers} people`;
  const lines = [`**${days} days in ${destination.name} for ${who}**`];
  if (!estimate.has_benchmark) {
    lines.push("I don't have cost data for that destination yet.");
  } else {
    lines.push(`About ${taka(estimate.estimated_total)} at a ${tierLabel} level, before getting there and back.`);
    for (const line of estimate.lines) lines.push(`• ${line.label}: ${taka(line.amount)}`);
    lines.push(`The bare minimum — beds, food and local transport at budget level — is about ${taka(estimate.minimum_total)}.`);
  }
  lines.push(
    trip && plain(trip.destination) !== plain(destination.name)
      ? `_Your ${trip.destination} trip hasn't been changed. Use Plan a trip to start a ${destination.name} one._`
      : "_Ready to go? Use Plan a trip to save it._"
  );
  return { reply: lines.join("\n"), estimate };
}

// ── Answers built from the open trip ─────────────────────────────────

async function weatherReply(trip, { asked }) {
  const days = await resolveTripDays(trip);
  const wet = rainyDays(days);
  const known = days.filter((d) => d.forecast);
  if (known.length === 0) {
    return `I don't have weather data for ${trip.destination} yet, so I can't say how your days look.`;
  }

  const span = days.length === 1 ? "your 1 day" : `your ${days.length} days`;
  const lines = [];
  if (asked === "rain") {
    lines.push(
      wet.length === 0
        ? `Good news: no rain is expected on ${days.length === 1 ? "your day" : `any of ${span}`} in ${trip.destination}.`
        : `${wet.length} of ${span} in ${trip.destination} ${wet.length === 1 ? "looks" : "look"} wet:`
    );
  } else {
    lines.push(`Weather for ${span} in ${trip.destination}:`);
  }

  const shown = asked === "rain" ? days.filter((d) => wet.some((w) => w.day === d.day)) : known;
  for (const d of shown.slice(0, 10)) {
    const f = d.forecast;
    const rain = f.rain_chance_pct != null ? `, ${f.rain_chance_pct}% chance of rain` : "";
    lines.push(`• Day ${d.day}: ${f.description}, ${Math.round(f.temp_min_c)}–${Math.round(f.temp_max_c)} °C${rain}`);
  }
  if (known.some((d) => d.forecast.source === "climate-normal")) {
    lines.push("_Days beyond the forecast window show the typical weather for that month._");
  }
  if (asked === "rain" && wet.length > 0) {
    lines.push("Keep those days for museums, markets and cafés, and save the boat trips and viewpoints for the dry ones.");
  }
  return lines.join("\n");
}

async function budgetVars(trip) {
  const summary = await buildBudgetSummary(trip);
  return {
    total_cost: (trip.estimated_total || summary.spent || 0).toLocaleString("en-US"),
    budget: (trip.budget || 0).toLocaleString("en-US"),
    spentLine:
      summary.expense_count > 0
        ? `So far you've logged ${taka(summary.spent)} across ${summary.expense_count} expense${summary.expense_count === 1 ? "" : "s"}, leaving ${taka(summary.remaining)}.`
        : "You haven't logged any expenses yet.",
  };
}

async function findOrCreateSession({ userId, tripId, sessionId }) {
  if (sessionId && mongoose.isValidObjectId(sessionId)) {
    const existing = await ChatSession.findOne({ _id: sessionId, user_id: userId, trip_id: tripId || null });
    if (existing) return existing;
  }
  const existing = await ChatSession.findOne({ user_id: userId, trip_id: tripId || null }).sort({ last_message_at: -1 });
  if (existing) return existing;
  return new ChatSession({ user_id: userId, trip_id: tripId || null });
}

// ── Handlers ─────────────────────────────────────────────────────────

export const getQuickActions = asyncHandler(async (req, res) => {
  const intents = await ChatIntent.find({ is_active: true, is_quick_action: true })
    .sort({ quick_action_order: 1 })
    .lean();
  res.json({
    quick_actions: intents.map((i) => ({ code: i.code, label: i.quick_action_label || i.label })),
  });
});

export const getSession = asyncHandler(async (req, res) => {
  const tripId = req.query.trip_id || null;
  if (tripId && !mongoose.isValidObjectId(tripId)) return res.json({ session: null });
  const session = await ChatSession.findOne({ user_id: req.user._id, trip_id: tripId })
    .sort({ last_message_at: -1 })
    .lean();
  res.json({ session: session || null });
});

export const sendMessage = asyncHandler(async (req, res) => {
  const message = String(req.body?.message || "").trim();
  if (!message) return res.status(400).json({ message: "message is required" });
  if (message.length > MAX_MESSAGE_LENGTH) {
    return res.status(400).json({ message: `Keep messages under ${MAX_MESSAGE_LENGTH} characters` });
  }

  const tripId = req.body?.trip_id || null;
  let trip = null;
  if (tripId) {
    trip = await findTripForUser(tripId, req.user._id, { level: VIEW });
    if (!trip) return res.status(404).json({ message: "Trip not found" });
  }

  let intent = await matchIntent(message);
  if (!intent) return res.status(503).json({ message: "No chat intents are configured — run the seed script." });

  const vars = {
    traveler_name: req.user.name,
    destination: trip?.destination || "",
    days: trip ? tripLength(trip) : "",
    budget: trip?.budget || "",
    saved: 0,
    total_cost: 0,
  };

  let reply;
  const action = intent.action?.type || "none";

  // A named destination is answered before anything else, so "I want to go
  // to Sajek" is never mistaken for an edit to the trip that's open.
  let enquiry = await planEnquiry(message, trip, action === "plan_enquiry");
  if (enquiry?.delegateTo) {
    intent = (await ChatIntent.findOne({ code: enquiry.delegateTo, is_active: true }).lean()) || intent;
    enquiry = null;
  }

  const currentAction = intent.action?.type || "none";

  if (enquiry) {
    reply = enquiry.reply;
  } else if (intent.requires_trip && !trip) {
    reply = "I need a trip to work with first — open one from your dashboard, then ask me again.";
  } else if (currentAction === "swap_weather_dependent") {
    reply = await weatherReply(trip, { asked: "rain" });
    if (intent.action?.params?.dry_run === false) {
      reply += "\n\n_I can't move activities around yet — that needs the day-by-day itinerary. Nothing on your trip was changed._";
    }
  } else if (PLAN_EDITING_ACTIONS.has(currentAction)) {
    reply =
      `I understood that as "${intent.label.toLowerCase()}", but I can't rewrite your ${trip.destination} plan from chat yet — ` +
      "that needs the day-by-day itinerary. Nothing on your trip was changed.\n" +
      "Meanwhile I can tell you what a trip costs, how your budget stands, or what the weather looks like.";
  } else if (intent.code === "ask_weather") {
    reply = trip
      ? await weatherReply(trip, { asked: "forecast" })
      : "Open a trip and I'll show the forecast for your dates. For the best months to visit a place, see its card on the Destinations page.";
  } else if (intent.code === "ask_budget" && trip) {
    const money = await budgetVars(trip);
    reply = `${fillTemplate(intent.response_template, { ...vars, ...money })}\n${money.spentLine}`;
  } else {
    reply = fillTemplate(intent.response_template, vars);
  }

  const session = await findOrCreateSession({ userId: req.user._id, tripId, sessionId: req.body?.session_id });
  session.messages.push({ role: "user", content: message });
  session.messages.push({ role: "assistant", content: reply, intent_code: intent.code, source: "database" });
  session.last_message_at = new Date();
  if (session.messages.length <= 2) session.title = message.slice(0, 60);
  await session.save();

  res.json({
    reply,
    intent_code: intent.code,
    source: "database",
    applied_changes: null,
    followup_suggestions: intent.followup_suggestions || [],
    session_id: session._id,
  });
});
