// FR-11 — Weather Forecast, served from the seeded WeatherForecast window.
//
// The endpoint is trip-scoped on purpose: the useful question isn't "what's
// the weather in Bangkok" but "what's the sky doing where I am on day 4".
// Day/city/forecast resolution lives in services/tripWeather.js so the chat
// assistant agrees with this endpoint about which days are wet.
import { resolveTripDays, rainyDays } from "../services/tripWeather.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { findTripForUser, VIEW } from "../services/tripAccess.js";

export const getTripWeather = asyncHandler(async (req, res) => {
  const trip = await findTripForUser(req.params.tripId, req.user._id, { level: VIEW });
  if (!trip) return res.status(404).json({ message: "Trip not found" });

  const days = await resolveTripDays(trip);
  res.json({ days, rainy_days: rainyDays(days) });
});
