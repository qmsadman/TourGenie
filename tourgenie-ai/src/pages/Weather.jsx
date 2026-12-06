import { useEffect, useState } from "react";
import AppShell from "../components/AppShell";
import { NoTripState } from "../components/ui/States";
import { PanelSkeleton } from "../components/Skeleton";
import WeatherBadge, { WeatherDetail } from "../components/WeatherBadge";
import RainyDayPlan from "../components/RainyDayPlan";
import BestTimeStrip from "../components/BestTimeStrip";
import { weatherApi } from "../lib/api";
import { useCurrentTrip } from "../context/TripContext";

// FR-11 — the forecast for each day of the open trip, the wet days among
// them, and the destination's best months to visit.

const TITLE = "Weather";

function formatDate(value) {
  return new Date(value).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export default function Weather() {
  const { currentTripId, currentTrip } = useCurrentTrip();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!currentTripId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    weatherApi
      .trip(currentTripId)
      .then((res) => !cancelled && setData(res))
      .catch((err) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [currentTripId]);

  if (!currentTripId) {
    return (
      <AppShell title={TITLE}>
        <NoTripState what="The forecast" />
      </AppShell>
    );
  }

  const destination = currentTrip?.destination || "";
  const days = data?.days || [];
  const hasForecast = days.some((d) => d.forecast);
  // The climate endpoint takes a slug or an id; the trip carries the id
  // (populated or not). Multi-city trips have none, so they get no strip.
  const destinationRef = currentTrip?.destination_id;
  const slug = (typeof destinationRef === "object" ? destinationRef?._id : destinationRef) || null;

  return (
    <AppShell title={TITLE} subtitle={destination ? `Day by day in ${destination}` : "Day by day for your trip"}>
      {error && (
        <div role="alert" className="bg-sunset/10 border border-sunset/30 text-sunset-dark text-sm rounded-lg px-4 py-3 mb-6">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <PanelSkeleton lines={2} />
          <PanelSkeleton lines={6} />
        </div>
      ) : !error && !hasForecast ? (
        <p className="text-sm text-ink-500">No weather data is recorded for {destination || "this destination"} yet.</p>
      ) : (
        !error && (
          <div className="space-y-6">
            <RainyDayPlan rainyDays={data?.rainy_days || []} totalDays={days.length} destination={destination} />

            <ol className="space-y-3">
              {days.map((d) => (
                <li key={d.day} className="card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <p className="font-display text-ink-900">
                      Day {d.day}
                      <span className="ml-2 text-sm font-sans text-ink-500">
                        {formatDate(d.date)}
                        {d.city ? ` · ${d.city}` : ""}
                      </span>
                    </p>
                    <WeatherBadge forecast={d.forecast} />
                  </div>
                  {d.forecast ? (
                    <>
                      <WeatherDetail forecast={d.forecast} />
                      {d.forecast.alerts?.length > 0 && (
                        <ul className="space-y-1 -mt-2">
                          {d.forecast.alerts.map((a, i) => (
                            <li key={i} className="text-xs text-sunset-dark">
                              <strong>{a.headline}</strong>
                              {a.description ? ` — ${a.description}` : ""}
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-ink-500">No forecast for this day.</p>
                  )}
                </li>
              ))}
            </ol>

            {slug && (
              <div className="card p-5">
                <h3 className="font-display text-lg text-ink-900 mb-3">Best time to visit {destination}</h3>
                <BestTimeStrip slug={slug} />
              </div>
            )}
          </div>
        )
      )}
    </AppShell>
  );
}
