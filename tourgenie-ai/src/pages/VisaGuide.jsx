import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  FileCheck2,
  ExternalLink,
  ShieldCheck,
  Clock,
  Wallet,
  CreditCard,
  CalendarClock,
  FileText,
  CheckCircle2,
  Circle,
  Loader2,
  AlertTriangle,
  Globe2,
  Info,
  ArrowLeft,
} from "lucide-react";
import AppShell from "../components/AppShell";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import Badge from "../components/ui/Badge";
import { visaApi, tripsApi } from "../lib/api";
import { useAuth } from "../context/AuthContext";

const REQUIREMENT_META = {
  e_visa: { label: "e-Visa required", tone: "sunset" },
  on_arrival: { label: "Visa on arrival / Online", tone: "gold" },
  yes: { label: "Visa required", tone: "sunset" },
  no: { label: "No visa needed", tone: "teal" },
};

function hostnameOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function VisaGuideBody() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const tripId = searchParams.get("trip") || "";
  const initialDest = (searchParams.get("destination") || "TH").toUpperCase();
  const initialNat = (searchParams.get("nationality") || user?.country_code || "BD").toUpperCase();

  const [countries, setCountries] = useState([
    { code: "BD", name: "Bangladesh" },
    { code: "TH", name: "Thailand" },
  ]);
  const [destinationCountry, setDestinationCountry] = useState(initialDest);
  const [nationality, setNationality] = useState(initialNat);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Optional trip progress when navigated from an itinerary/trip
  const [tripProgress, setTripProgress] = useState(null);
  const [canEditTrip, setCanEditTrip] = useState(false);
  const [savingStep, setSavingStep] = useState(null);

  useEffect(() => {
    visaApi
      .countries()
      .then((res) => {
        if (res?.countries?.length) setCountries(res.countries);
      })
      .catch(() => {});
  }, []);

  // Sync user's profile country if they haven't explicitly picked another nationality in the URL
  useEffect(() => {
    if (!searchParams.get("nationality") && user?.country_code) {
      setNationality(user.country_code.toUpperCase());
    }
  }, [user?.country_code, searchParams]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    visaApi
      .guide({ destination_country: destinationCountry, nationality })
      .then((res) => !cancelled && setData(res))
      .catch((err) => !cancelled && setError(err.message || "Could not load visa guidance"))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [destinationCountry, nationality]);

  useEffect(() => {
    if (!tripId || !user) {
      setTripProgress(null);
      setCanEditTrip(false);
      return;
    }
    let cancelled = false;
    tripsApi
      .visa(tripId, nationality)
      .then((res) => {
        if (cancelled) return;
        setTripProgress(res.visa_progress || null);
        setCanEditTrip(res.role === "owner" || res.role === "editor");
      })
      .catch(() => {
        if (!cancelled) {
          setTripProgress(null);
          setCanEditTrip(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tripId, user, nationality]);

  function updateSelection(nextDest, nextNat) {
    setDestinationCountry(nextDest);
    setNationality(nextNat);
    const next = new URLSearchParams(searchParams);
    next.set("destination", nextDest);
    next.set("nationality", nextNat);
    setSearchParams(next, { replace: true });
  }

  async function toggleTripStep(stepNumber, currentlyDone) {
    if (!tripId || !canEditTrip || savingStep !== null) return;
    setSavingStep(stepNumber);
    try {
      const res = await tripsApi.updateVisaProgress(tripId, {
        step_number: stepNumber,
        done: !currentlyDone,
        nationality,
      });
      setTripProgress(res.visa_progress);
    } catch (err) {
      setError(err.message || "Could not save checklist progress");
    } finally {
      setSavingStep(null);
    }
  }

  const guide = data?.guide || null;
  const reqMeta = guide ? REQUIREMENT_META[guide.visa_required] || REQUIREMENT_META.yes : null;
  const officialHost = useMemo(() => (guide?.official_url ? hostnameOf(guide.official_url) : ""), [guide?.official_url]);
  const completedSet = useMemo(() => new Set(tripProgress?.completed_steps || []), [tripProgress]);

  return (
    <div className="space-y-6">
      {tripId && user && (
        <div>
          <Link
            to="/itinerary"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-dark hover:text-teal"
          >
            <ArrowLeft className="w-4 h-4" /> Back to trip itinerary
          </Link>
        </div>
      )}

      {/* Passport & destination selector (FR-25.3) */}
      <section className="card p-6">
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-500 mb-1.5 flex items-center gap-1.5">
              <Globe2 className="w-3.5 h-3.5 text-teal-dark" />
              Passport / Nationality
            </span>
            <select
              value={nationality}
              onChange={(e) => updateSelection(destinationCountry, e.target.value)}
              className="input"
            >
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
            <span className="text-2xs text-ink-500 mt-1 block">
              {user?.country_code
                ? `Defaults to your profile country (${user.country_code}); switch to check another passport.`
                : "Choose the passport you are travelling on."}
            </span>
          </label>

          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-500 mb-1.5 flex items-center gap-1.5">
              <FileCheck2 className="w-3.5 h-3.5 text-teal-dark" />
              Destination Country
            </span>
            <select
              value={destinationCountry}
              onChange={(e) => updateSelection(e.target.value, nationality)}
              className="input"
            >
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
            <span className="text-2xs text-ink-500 mt-1 block">
              Select where you plan to travel.
            </span>
          </label>
        </div>
      </section>

      {error && (
        <div className="flex items-start gap-2 bg-sunset/10 border border-sunset/30 text-sunset-dark text-sm rounded-xl px-4 py-3">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="card p-10 flex items-center justify-center gap-2 text-sm text-ink-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading visa guidance…
        </div>
      ) : data?.domestic ? (
        /* FR-25.4 — Domestic travel: "No visa needed" and NO application link */
        <section className="card p-8 text-center max-w-2xl mx-auto">
          <span className="w-12 h-12 rounded-2xl bg-teal-light text-teal-dark inline-flex items-center justify-center mb-4">
            <CheckCircle2 className="w-6 h-6" />
          </span>
          <h2 className="font-display text-2xl text-ink-900">No visa needed</h2>
          <p className="text-sm text-ink-600 mt-2 leading-relaxed">
            You selected <strong>{data.nationality_name}</strong> travelling within{" "}
            <strong>{data.destination_country_name}</strong>. Domestic journeys require no visa application.
          </p>
        </section>
      ) : !guide ? (
        <section className="card p-8 text-center max-w-2xl mx-auto">
          <Info className="w-6 h-6 text-ink-500 mx-auto mb-3" />
          <h2 className="font-display text-xl text-ink-900">No published guide for this route yet</h2>
          <p className="text-sm text-ink-600 mt-2 leading-relaxed">{data?.message}</p>
        </section>
      ) : (
        <div className="grid lg:grid-cols-3 gap-6 items-start">
          {/* Main column: overview, steps, required documents */}
          <div className="lg:col-span-2 space-y-6">
            <section className="card p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    {reqMeta && <Badge tone={reqMeta.tone}>{reqMeta.label}</Badge>}
                    {guide.nationality_code === "*" && (
                      <Badge tone="neutral">General foreign visitors</Badge>
                    )}
                    {tripProgress && tripId && (
                      <Badge tone={tripProgress.status === "done" ? "teal" : tripProgress.status === "in_progress" ? "gold" : "neutral"}>
                        Trip progress: {tripProgress.status.replace("_", " ")}
                      </Badge>
                    )}
                  </div>
                  <h2 className="font-display text-2xl text-ink-900">
                    {data.nationality_name} → {data.destination_country_name}
                  </h2>
                </div>
                {guide.official_url && (
                  <a
                    href={guide.official_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sunset hover:bg-sunset-dark text-ink-fixed text-sm font-semibold transition-colors shrink-0"
                  >
                    Apply on the official website
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}
              </div>

              {guide.summary && (
                <p className="text-sm text-ink-700 leading-relaxed">{guide.summary}</p>
              )}

              {guide.visa_types?.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-500 mb-2">
                    Relevant tourist visa types
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {guide.visa_types.map((vt) => (
                      <span
                        key={vt}
                        className="px-3 py-1 rounded-full bg-paper border border-sand text-xs font-medium text-ink-800"
                      >
                        {vt}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Step-by-step process (FR-25.1 / FR-25.9) */}
            {guide.steps?.length > 0 && (
              <section className="card p-6">
                <div className="flex items-center justify-between gap-2 mb-4">
                  <h3 className="font-display text-xl text-ink-900">Step-by-step process</h3>
                  {tripProgress && tripId && (
                    <span className="text-xs font-mono text-ink-500">
                      {completedSet.size}/{guide.steps.length} completed
                    </span>
                  )}
                </div>
                <ol className="space-y-3">
                  {guide.steps.map((step) => {
                    const done = completedSet.has(step.step_number);
                    const interactive = Boolean(tripId && canEditTrip);
                    return (
                      <li
                        key={step.step_number}
                        className={`p-4 rounded-xl border transition-colors ${
                          done ? "bg-teal/10 border-teal/30" : "bg-paper border-sand"
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          {interactive ? (
                            <button
                              type="button"
                              onClick={() => toggleTripStep(step.step_number, done)}
                              disabled={savingStep !== null}
                              aria-label={`Mark step ${step.step_number} ${done ? "incomplete" : "done"}`}
                              className="mt-0.5 text-teal-dark hover:opacity-80 shrink-0"
                            >
                              {savingStep === step.step_number ? (
                                <Loader2 className="w-5 h-5 animate-spin" />
                              ) : done ? (
                                <CheckCircle2 className="w-5 h-5" />
                              ) : (
                                <Circle className="w-5 h-5 text-ink-400" />
                              )}
                            </button>
                          ) : (
                            <span className="w-6 h-6 rounded-full bg-teal-light text-teal-dark font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                              {step.step_number}
                            </span>
                          )}
                          <div>
                            <h4 className={`text-sm font-semibold ${done ? "line-through text-ink-500" : "text-ink-900"}`}>
                              {interactive ? `${step.step_number}. ` : ""}
                              {step.title}
                            </h4>
                            <p className="text-sm text-ink-600 mt-1 leading-relaxed">{step.description}</p>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}

            {/* Required documents */}
            {guide.documents_required?.length > 0 && (
              <section className="card p-6">
                <h3 className="font-display text-xl text-ink-900 mb-3 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-teal-dark" />
                  Documents typically required
                </h3>
                <ul className="space-y-2">
                  {guide.documents_required.map((doc, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 text-sm text-ink-700">
                      <CheckCircle2 className="w-4 h-4 text-teal-dark shrink-0 mt-0.5" />
                      <span>{doc}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          {/* Right sidebar: quick facts, official link & advisory notice */}
          <aside className="space-y-4">
            <div className="card p-6 space-y-4">
              <h3 className="font-display text-lg text-ink-900">Key details</h3>
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-xs text-ink-500 flex items-center gap-1.5">
                    <Wallet className="w-3.5 h-3.5" /> Indicative fee
                  </dt>
                  <dd className="font-medium text-ink-900 mt-0.5">
                    {guide.indicative_fee > 0
                      ? `${guide.indicative_fee.toLocaleString()} ${guide.fee_currency}`
                      : "Varies by nationality"}
                    {guide.fee_note && (
                      <span className="block text-xs font-normal text-ink-600 mt-0.5">{guide.fee_note}</span>
                    )}
                  </dd>
                </div>

                {guide.processing_time && (
                  <div className="pt-2 border-t border-sand">
                    <dt className="text-xs text-ink-500 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" /> Processing time
                    </dt>
                    <dd className="font-medium text-ink-900 mt-0.5">{guide.processing_time}</dd>
                  </div>
                )}

                {guide.validity && (
                  <div className="pt-2 border-t border-sand">
                    <dt className="text-xs text-ink-500 flex items-center gap-1.5">
                      <CalendarClock className="w-3.5 h-3.5" /> Validity & stay
                    </dt>
                    <dd className="font-medium text-ink-900 mt-0.5">{guide.validity}</dd>
                  </div>
                )}

                {guide.payment_method && (
                  <div className="pt-2 border-t border-sand">
                    <dt className="text-xs text-ink-500 flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5" /> Where & how to pay
                    </dt>
                    <dd className="text-xs text-ink-700 mt-0.5 leading-relaxed">{guide.payment_method}</dd>
                  </div>
                )}
              </dl>

              {guide.official_url && (
                <div className="pt-3 border-t border-sand space-y-2">
                  <a
                    href={guide.official_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal hover:bg-teal-dark text-paper-fixed text-sm font-semibold transition-colors"
                  >
                    Apply on official website
                    <ExternalLink className="w-4 h-4" />
                  </a>
                  <p className="text-2xs text-ink-500 text-center font-mono break-all">
                    {guide.authorized_agency && guide.authorized_agency_name
                      ? `Authorized agency: ${guide.authorized_agency_name} (${officialHost})`
                      : `Official government domain: ${officialHost}`}
                  </p>
                </div>
              )}

              {guide.notes && (
                <p className="text-xs text-ink-600 bg-paper border border-sand rounded-xl p-3 leading-relaxed">
                  {guide.notes}
                </p>
              )}
            </div>

            {/* FR-25.7 / FR-25.8 / SA-3 / BR-5 mandatory verification & non-processing notice */}
            <div className="card p-5 space-y-2 bg-gold/10 border-gold/30">
              <p className="text-xs font-semibold text-ink-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-teal-dark shrink-0" />
                Last verified:{" "}
                {guide.last_verified_at
                  ? new Date(guide.last_verified_at).toLocaleDateString("en-GB", { dateStyle: "medium" })
                  : "Pending verification"}
              </p>
              <p className="text-xs text-ink-700 leading-relaxed">{data.disclaimer}</p>
              <p className="text-2xs text-ink-600 leading-relaxed">
                TourGenie never collects passport scans for visa applications, charges visa fees, or forwards personal data to external portals.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

export default function VisaGuide() {
  const { user, loading } = useAuth();

  if (loading) return null;

  if (user) {
    return (
      <AppShell
        title="Visa Guide"
        subtitle="Official application steps, required documents, and direct government portal links."
      >
        <VisaGuideBody />
      </AppShell>
    );
  }

  return (
    <div className="bg-paper min-h-screen">
      <Navbar />
      <div className="max-w-6xl mx-auto px-6 py-14">
        <h1 className="font-display text-3xl text-ink-900 mb-2">Visa Guide</h1>
        <p className="text-ink-600 mb-8">
          Official application steps, required documents, and direct government portal links.
        </p>
        <VisaGuideBody />
      </div>
      <Footer />
    </div>
  );
}
