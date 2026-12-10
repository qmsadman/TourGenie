import { X, Navigation, Clock, Wallet, Leaf, Landmark, Building2, CalendarRange, Plane, Train, Ship, Bus, Car, Star } from "lucide-react";
import BestTimeStrip from "./BestTimeStrip";

// Up to four destinations side by side: when to go, how to get there from the
// traveller's origin, what a day costs, what there is to do and where to stay.
// One row per attribute across every column, so the eye compares one thing at
// a time rather than reading four cards top to bottom.

const MODE_ICON = { flight: Plane, train: Train, launch: Ship, bus: Bus, driving: Car };

const TYPE_TONE = {
  beach: "bg-teal-light text-teal-dark",
  island: "bg-teal-light text-teal-dark",
  hill: "bg-gold/20 text-ink-800",
  forest: "bg-teal-light text-teal-dark",
  nature: "bg-teal-light text-teal-dark",
  heritage: "bg-sunset-light text-sunset-dark",
  city: "bg-sand/60 text-ink-800",
  metro: "bg-sand/60 text-ink-800",
};

function formatDuration(minutes) {
  if (!minutes && minutes !== 0) return "—";
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

function CompareRow({ label, icon: Icon, children }) {
  return (
    <div className="border-t border-sand pt-3 mt-3 first:border-0 first:pt-0 first:mt-0">
      <p className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wide text-ink-500 mb-1.5">
        {Icon && <Icon className="w-3 h-3" />}
        {label}
      </p>
      {children}
    </div>
  );
}

export default function DestinationCompare({ comparison, onRemove }) {
  return (
      <div className="overflow-x-auto -mx-6 md:-mx-10 px-6 md:px-10 pb-4">
        <div
          className="grid gap-4 min-w-max"
          style={{ gridTemplateColumns: `repeat(${comparison.columns.length}, minmax(280px, 340px))` }}
        >
          {comparison.columns.map((col) => {
            const d = col.destination;
            const JourneyIcon = MODE_ICON[col.journey?.mode] || Navigation;
            return (
              <article key={d.slug} className="p-4 card shadow-soft">
                <header className="mb-3">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-display text-lg text-ink-900 leading-tight">{d.name}</h2>
                    <button
                      onClick={() => onRemove(d.slug)}
                      className="w-6 h-6 rounded-lg flex items-center justify-center text-ink-900/30 hover:text-sunset-dark hover:bg-sunset/10 shrink-0"
                      aria-label={`Remove ${d.name}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-sm text-ink-500">{d.country}{d.division ? ` · ${d.division}` : ""}</p>
                  <span className={`inline-block mt-1.5 px-2 py-0.5 rounded-full text-3xs font-semibold ${TYPE_TONE[d.type] || "bg-sand/60 text-ink-800"}`}>
                    {d.type}
                  </span>
                </header>

                <CompareRow label="Best time to visit" icon={CalendarRange}>
                  <BestTimeStrip months={col.months} summary={col.climate_summary} compact />
                </CompareRow>

                <CompareRow label="Getting there" icon={JourneyIcon}>
                  {col.journey ? (
                    <div className="text-sm text-ink-900/70 space-y-1">
                      <p className="flex flex-wrap gap-x-3">
                        <span className="flex items-center gap-1"><Navigation className="w-3 h-3" />{col.journey.distance_km} km</span>
                        <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{formatDuration(col.journey.duration_min)}</span>
                      </p>
                      <p className="flex flex-wrap gap-x-3">
                        {col.journey.est_fare_bdt > 0 && (
                          <span className="flex items-center gap-1"><Wallet className="w-3 h-3" />৳{col.journey.est_fare_bdt.toLocaleString()}</span>
                        )}
                        {col.journey.carbon_kg > 0 && (
                          <span className="flex items-center gap-1"><Leaf className="w-3 h-3" />{col.journey.carbon_kg} kg CO₂</span>
                        )}
                      </p>
                      <p className="text-2xs text-ink-500">
                        by {col.journey.mode}
                        {!col.journey.direct && col.journey.via.length > 0 && ` · via ${col.journey.via.join(", ")}`}
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-ink-500">
                      No route recorded from {comparison.origin || "your origin"}.
                    </p>
                  )}
                </CompareRow>

                <CompareRow label="Cost per person per day" icon={Wallet}>
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    {["budget", "mid", "luxury"].map((tier) => (
                      <div key={tier} className="p-2 rounded-lg bg-paper border border-sand">
                        <p className="text-3xs uppercase tracking-wide text-ink-500">{tier}</p>
                        <p className="text-sm font-semibold text-ink-900 mt-0.5">
                          {col.cost[tier] ? `৳${col.cost[tier].per_day.toLocaleString()}` : "—"}
                        </p>
                      </div>
                    ))}
                  </div>
                  {col.cost.mid?.notes && (
                    <p className="mt-1.5 text-2xs text-ink-500 leading-snug">{col.cost.mid.notes}</p>
                  )}
                </CompareRow>

                <CompareRow label="What there is to do" icon={Landmark}>
                  <p className="text-sm text-ink-900/70">
                    <span className="font-semibold text-ink-900">{col.attractions.count}</span> attractions
                    {col.attractions.free_count > 0 && (
                      <span className="text-ink-500"> · {col.attractions.free_count} free</span>
                    )}
                  </p>
                  {col.attractions.top.length > 0 && (
                    <ul className="mt-1.5 space-y-0.5">
                      {col.attractions.top.map((a) => (
                        <li key={a.name} className="text-2xs text-ink-600 truncate">· {a.name}</li>
                      ))}
                    </ul>
                  )}
                </CompareRow>

                <CompareRow label="Where to stay" icon={Building2}>
                  {col.hotels.count > 0 ? (
                    <p className="text-sm text-ink-900/70">
                      <span className="font-semibold text-ink-900">{col.hotels.count}</span> hotels ·
                      ৳{col.hotels.min_price?.toLocaleString()}–৳{col.hotels.max_price?.toLocaleString()}
                      {col.hotels.avg_rating > 0 && (
                        <span className="inline-flex items-center gap-0.5 ml-1.5 text-ink-500">
                          <Star className="w-3 h-3 fill-gold text-gold" />
                          {col.hotels.avg_rating.toFixed(1)}
                        </span>
                      )}
                    </p>
                  ) : (
                    <p className="text-sm text-ink-500">No hotels recorded yet.</p>
                  )}
                </CompareRow>

                <CompareRow label="Suggested length" icon={CalendarRange}>
                  <p className="text-sm text-ink-900/70">
                    <span className="font-semibold text-ink-900">{d.recommended_days}</span> days
                  </p>
                  {d.summary && (
                    <p className="mt-1.5 text-2xs text-ink-600 leading-relaxed">{d.summary}</p>
                  )}
                </CompareRow>
              </article>
            );
          })}
        </div>
      </div>
  );
}
