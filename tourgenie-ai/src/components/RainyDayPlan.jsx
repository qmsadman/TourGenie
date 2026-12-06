import { CloudRain, Sun } from "lucide-react";

// FR-05 × FR-11 — which days of the trip look wet, and what to do about it.
//
// Built from the trip's forecast alone. Once the trip has a day-by-day
// itinerary, this is where its weather-dependent activities can be swapped
// for indoor ones.

export default function RainyDayPlan({ rainyDays = [], totalDays = 0, destination = "" }) {
  const dry = rainyDays.length === 0;

  return (
    <div className="w-full p-4 card">
      <div className="flex items-start gap-3">
        <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${dry ? "bg-gold/20" : "bg-teal-light"}`}>
          {dry ? (
            <Sun className="w-4 h-4 text-gold" strokeWidth={1.75} />
          ) : (
            <CloudRain className="w-4 h-4 text-teal-dark" strokeWidth={1.75} />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-base text-ink-900">Rainy day plan</h3>
          <p className="text-sm text-ink-900/70 leading-relaxed mt-1">
            {dry
              ? `No rain expected on any of your ${totalDays} days${destination ? ` in ${destination}` : ""}.`
              : `${rainyDays.length} of your ${totalDays} days look wet. Keep those for museums, markets and cafés, and save boat trips and viewpoints for the dry days.`}
          </p>
        </div>
      </div>

      {!dry && (
        <div className="flex flex-wrap gap-1.5 mt-3">
          {rainyDays.map((d) => (
            <span
              key={d.day}
              title={`${d.city} · ${d.description}${d.rain_chance_pct != null ? ` · ${d.rain_chance_pct}% chance of rain` : ""}`}
              className={`px-2 py-0.5 rounded-full text-3xs font-semibold ${
                d.severe ? "bg-sunset-light text-sunset-dark" : "bg-teal-light text-teal-dark"
              }`}
            >
              Day {d.day} · {d.description}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
