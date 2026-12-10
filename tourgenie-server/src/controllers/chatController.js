// FR-05 — AI Chat Assistant, answered from the database.
//
// Every message is matched against ChatIntent (regex first, then a keyword
// fallback). Questions are answered from the matched intent's template,
// filled with the open trip's own figures: its budget and spending, its
// forecast, and an estimate for any destination the traveller names. No AI
// provider is needed, so the assistant works with zero keys configured.
//
// Two kinds of request change the day-by-day plan:
//   - "What if it rains?" / "swap the rainy days now" go to the rainy-day
//     rewriter, which works from the forecast and the attraction catalogue
//     alone, so it needs no AI key either.
//   - "Make it cheaper", "add a day", "vegetarian only"… hand the traveller's
//     own words to the AI planner along with the current itinerary, then save
//     the result the same way generation does. These need a provider key; if
//     there isn't one, or the planner fails, the plan is left untouched and
//     the reply says so.
import mongoose from "mongoose";
import ChatSession from "../models/ChatSession.js";
import ChatIntent from "../models/ChatIntent.js";
import Destination from "../models/Destination.js";
import ItineraryItem from "../models/ItineraryItem.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { resolveTrip, VIEW, EDIT, OWN } from "../services/tripAccess.js";
import { estimateTripBudget } from "../services/budgetEstimator.js";
import { resolveTripDays, rainyDays, tripLength } from "../services/tripWeather.js";
import { planWeatherSwaps } from "../services/weatherRewriter.js";
import { adjustItineraryWithAI } from "../services/aiPlanner.js";
import { buildBudgetSummary } from "./expenseController.js";
import { loadAttractionContext, augmentTravelItems, persistItinerary } from "./itineraryController.js";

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
const DAY_MS = 86400000;
const AI_SOURCES = new Set(["groq", "claude", "openai"]);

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

// ── Changing the plan ────────────────────────────────────────────────

const planCost = (items) => items.reduce((sum, i) => sum + (Number(i.est_cost) || 0), 0);

function weatherSwapReply(result) {
  const lines = [result.summary];
  for (const swap of result.swaps.slice(0, 6)) {
    lines.push(`• Day ${swap.day}, ${swap.time}: "${swap.from.activity}" → ${swap.to.activity} (${swap.to.detail})`);
  }
  if (result.swaps.length > 6) lines.push(`• …and ${result.swaps.length - 6} more`);
  for (const miss of result.unmatched.slice(0, 3)) {
    lines.push(`• Day ${miss.day}, ${miss.time}: "${miss.activity}" — ${miss.reason}`);
  }
  return lines.join("\n");
}

/**
 * Rewrites the plan with the AI planner, using the traveller's message as the
 * instruction. Throws, leaving the plan as it was, if no provider answers.
 */
async function applyItineraryEdit(trip, instruction, action) {
  const before = await ItineraryItem.find({ trip_id: trip._id }).sort({ day: 1, time: 1 });
  const { attractions, candidateCities, mustVisitIds, mealGuidance } = await loadAttractionContext(trip);

  const { items, provider } = await adjustItineraryWithAI(
    trip, attractions, before, instruction, candidateCities, mustVisitIds, mealGuidance
  );
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("the planner returned an empty itinerary");
  }

  // Adding or dropping a day changes the trip itself, not only its plan, so
  // the end date follows the new last day. Other edits keep the dates.
  const lastDay = items.reduce((max, i) => Math.max(max, Number(i.day) || 0), 0);
  const lengthBefore = tripLength(trip);
  if ((action === "add_day" || action === "remove_day") && lastDay > 0 && lastDay !== lengthBefore) {
    const start = new Date(trip.start_date);
    start.setUTCHours(0, 0, 0, 0);
    trip.end_date = new Date(start.getTime() + (lastDay - 1) * DAY_MS);
  }

  await augmentTravelItems(items, trip);
  const created = await persistItinerary(trip, items);

  const costBefore = planCost(before);
  const costAfter = planCost(created);
  return {
    provider,
    days: tripLength(trip),
    lengthBefore,
    costBefore,
    costAfter,
    applied_changes: {
      action,
      items_added: Math.max(0, created.length - before.length),
      items_removed: Math.max(0, before.length - created.length),
      items_updated: Math.min(before.length, created.length),
      cost_delta: Math.round(costAfter - costBefore),
    },
  };
}

function editReply(trip, intent, result) {
  const lines = [`Done — I've reworked your ${trip.destination} plan (${intent.label.toLowerCase()}).`];
  if (result.days !== result.lengthBefore) {
    const direction = result.days < result.lengthBefore ? "down" : "up";
    lines.push(`The trip is now ${result.days} day${result.days === 1 ? "" : "s"} long, ${direction} from ${result.lengthBefore}.`);
  }
  const delta = result.costAfter - result.costBefore;
  lines.push(
    delta === 0
      ? `The planned activities still come to ${taka(result.costAfter)}.`
      : `The planned activities now come to ${taka(result.costAfter)}, ${delta < 0 ? "down" : "up"} ${taka(Math.abs(delta))} from ${taka(result.costBefore)}.`
  );
  lines.push("_Check the Itinerary page — you can still move or remove anything by hand._");
  return lines.join("\n");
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
  let role = null;
  if (tripId) {
    ({ trip, role } = await resolveTrip(tripId, req.user._id, { level: VIEW }));
    if (!trip) return res.status(404).json({ message: "Trip not found" });
  }
  // The rainy-day rewrite only moves rows, so anyone who may edit the trip
  // can ask for it. An AI edit replaces every row, so it is kept to the
  // owner: two people doing that at once would silently lose one rewrite.
  const mayEdit = role === OWN || role === EDIT;
  const mayRewrite = role === OWN;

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
  let source = "database";
  let appliedChanges = null;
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
  } else if (trip && (currentAction === "swap_weather_dependent" || PLAN_EDITING_ACTIONS.has(currentAction))) {
    const isSwap = currentAction === "swap_weather_dependent";
    const hasPlan = await ItineraryItem.exists({ trip_id: trip._id });

    if (!hasPlan) {
      reply = isSwap ? `${await weatherReply(trip, { asked: "rain" })}\n\n` : "";
      reply +=
        `_Your ${trip.destination} trip has no day-by-day plan yet. Generate one on the Itinerary page and I can ` +
        (isSwap ? "move its outdoor activities off the wet days._" : "change it from here._");
    } else if (isSwap && !mayEdit) {
      reply = "Only people who can edit this trip can have the assistant reshuffle it for the weather.";
    } else if (isSwap) {
      const result = await planWeatherSwaps(trip, { apply: intent.action?.params?.dry_run === false });
      reply = weatherSwapReply(result);
      if (result.applied) {
        appliedChanges = {
          action: "swap_weather_dependent",
          items_added: 0,
          items_removed: 0,
          items_updated: result.swaps.length,
          cost_delta: Math.round(result.cost_delta || 0),
        };
      }
    } else if (!mayRewrite) {
      reply =
        "This trip is shared with you, and an assistant edit rewrites the whole plan — so only its owner can ask for one. " +
        "You can still add, move and remove activities yourself on the Itinerary page.";
    } else {
      try {
        const result = await applyItineraryEdit(trip, message, currentAction);
        if (AI_SOURCES.has(result.provider)) source = result.provider;
        appliedChanges = result.applied_changes;
        reply = editReply(trip, intent, result);
      } catch (err) {
        reply =
          `I couldn't make that change (${err.message}). Nothing on your ${trip.destination} plan was changed — ` +
          "try rephrasing it, or edit the Itinerary page directly.";
      }
    }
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
  session.messages.push({
    role: "assistant",
    content: reply,
    intent_code: intent.code,
    source,
    applied_changes: appliedChanges,
  });
  session.last_message_at = new Date();
  if (session.messages.length <= 2) session.title = message.slice(0, 60);
  await session.save();

  res.json({
    reply,
    intent_code: intent.code,
    source,
    applied_changes: appliedChanges,
    followup_suggestions: intent.followup_suggestions || [],
    session_id: session._id,
  });
});
