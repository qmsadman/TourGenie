// Resolves a trip into its days, the city each day happens in, and the
// weather for that city on that date.
//
// Shared by FR-11 (the forecast endpoint) and the chat assistant, so both
// agree on what "day 4 is wet" means. Beyond the generated forecast window it
// falls back to the monthly climate normals, labelled as such — described
// climate, not a forecast.
//
// Every day is placed in the trip's destination (or its entry city for a
// multi-city trip). Once trips carry a day-by-day itinerary, the city of each
// day can come from there instead.
import WeatherForecast from "../models/WeatherForecast.js";
import ClimateNormal from "../models/ClimateNormal.js";

const DAY_MS = 86400000;

export function utcDay(value) {
  const d = new Date(value);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

// Conditions that actually disrupt an outdoor plan. Cloud and haze do not.
export const WET_CONDITIONS = ["light-rain", "rain", "heavy-rain", "thunderstorm"];
export const SEVERE_CONDITIONS = ["heavy-rain", "thunderstorm"];

export function isWet(forecast) {
  if (!forecast) return false;
  if (WET_CONDITIONS.includes(forecast.condition)) return true;
  // A day the model calls "cloudy" but gives a high rain chance still ruins
  // a boat trip.
  return (forecast.rain_chance_pct ?? 0) >= 70;
}

function fromForecast(f) {
  return {
    temp_min_c: f.temp_min_c,
    temp_max_c: f.temp_max_c,
    feels_like_c: f.feels_like_c,
    condition: f.condition,
    description: f.description,
    rain_chance_pct: f.rain_chance_pct,
    rain_mm: f.rain_mm,
    humidity_pct: f.humidity_pct,
    sunrise: f.sunrise,
    sunset: f.sunset,
    alerts: f.alerts || [],
    source: "forecast",
  };
}

function fromNormal(n) {
  return {
    temp_min_c: n.temp_min_c,
    temp_max_c: n.temp_max_c,
    feels_like_c: n.temp_max_c,
    condition: n.dominant_condition,
    description: `Typical ${n.month_name} weather`,
    rain_chance_pct: null,
    rain_mm: null,
    humidity_pct: n.humidity_pct,
    sunrise: "",
    sunset: "",
    alerts: [],
    source: "climate-normal",
  };
}

/**
 * @returns {Promise<Array<{day, date, city, forecast}>>}
 */
/** Days in the trip, counting both ends. Trips written by an upsert never ran
 *  the hook that stores duration_days, so the dates are the fallback. */
export function tripLength(trip) {
  if (trip.duration_days) return Math.max(1, trip.duration_days);
  const span = utcDay(trip.end_date) - utcDay(trip.start_date);
  return Number.isFinite(span) ? Math.max(1, Math.round(span / DAY_MS) + 1) : 1;
}

export async function resolveTripDays(trip) {
  const numDays = tripLength(trip);
  const city = trip.multi_city ? trip.entry_city || trip.destination : trip.destination;
  // The destination id is the reliable key; the name is the fallback for
  // trips planned before destinations were resolved to ids.
  const byId = !trip.multi_city && trip.destination_id;
  const placeFilter = byId ? { destination_id: trip.destination_id } : { city };

  const start = utcDay(trip.start_date);
  const days = Array.from({ length: numDays }, (_, i) => ({
    day: i + 1,
    date: new Date(start.getTime() + i * DAY_MS),
    city,
  }));
  if (!city && !byId) return days.map((d) => ({ ...d, forecast: null }));

  const [forecasts, normals] = await Promise.all([
    WeatherForecast.find({
      ...placeFilter,
      date: { $gte: days[0].date, $lte: days[days.length - 1].date },
    }).lean(),
    ClimateNormal.find(placeFilter).lean(),
  ]);

  const forecastByDate = new Map(forecasts.map((f) => [utcDay(f.date).toISOString().slice(0, 10), f]));
  const normalByMonth = new Map(normals.map((n) => [n.month, n]));

  return days.map((d) => {
    const f = forecastByDate.get(d.date.toISOString().slice(0, 10));
    if (f) return { ...d, city: f.city || d.city, forecast: fromForecast(f) };
    const n = normalByMonth.get(d.date.getUTCMonth() + 1);
    if (n) return { ...d, city: n.city || d.city, forecast: fromNormal(n) };
    return { ...d, forecast: null };
  });
}

/** The wet days of a resolved trip, in the shape the UI and the chat both use. */
export function rainyDays(days) {
  return days
    .filter((d) => isWet(d.forecast))
    .map((d) => ({
      day: d.day,
      date: d.date,
      city: d.city,
      description: d.forecast.description,
      rain_chance_pct: d.forecast.rain_chance_pct,
      severe: SEVERE_CONDITIONS.includes(d.forecast.condition),
    }));
}

export default { resolveTripDays, rainyDays, isWet, utcDay, WET_CONDITIONS, SEVERE_CONDITIONS };
