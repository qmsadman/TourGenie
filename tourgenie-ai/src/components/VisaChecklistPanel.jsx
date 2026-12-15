import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  FileCheck2,
  ExternalLink,
  CheckCircle2,
  Circle,
  Loader2,
  ShieldCheck,
  Clock,
  ArrowRight,
  AlertTriangle,
} from "lucide-react";
import { tripsApi } from "../lib/api";
import Badge from "./ui/Badge";

const VISA_TYPE_LABEL = {
  e_visa: { label: "e-Visa required", tone: "sunset" },
  on_arrival: { label: "Visa on arrival", tone: "gold" },
  yes: { label: "Visa required", tone: "sunset" },
  no: { label: "No visa needed", tone: "teal" },
};

const PROGRESS_LABEL = {
  not_started: { label: "Not started", tone: "neutral" },
  in_progress: { label: "In progress", tone: "gold" },
  done: { label: "Done", tone: "teal" },
  not_needed: { label: "No visa needed", tone: "teal" },
};

function hostnameOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/**
 * FR-25.2 / FR-25.9 — Compact visa readiness card for the Itinerary screen.
 * Shows visa status (not_started / in_progress / done), interactive step
 * checklist for owners/editors, and the official portal link in a new tab.
 */
export default function VisaChecklistPanel({ tripId, canEdit = true }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savingStep, setSavingStep] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!tripId) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    tripsApi
      .visa(tripId)
      .then((res) => !cancelled && setData(res))
      .catch((err) => !cancelled && setError(err.message || "Could not load visa guidance"))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [tripId]);

  async function toggleStep(stepNumber, currentlyDone) {
    if (!canEdit || savingStep !== null) return;
    setSavingStep(stepNumber);
    setError("");
    try {
      const res = await tripsApi.updateVisaProgress(tripId, {
        step_number: stepNumber,
        done: !currentlyDone,
      });
      setData((prev) => (prev ? { ...prev, visa_progress: res.visa_progress } : prev));
    } catch (err) {
      setError(err.message || "Could not update visa step");
    } finally {
      setSavingStep(null);
    }
  }

  if (loading) {
    return (
      <div className="card p-5 text-sm text-ink-500 flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Checking visa requirements…
      </div>
    );
  }

  if (!data) return null;

  // FR-25.4 — Domestic trips show "No visa needed" and never an application link.
  if (data.domestic) {
    return (
      <div className="card p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-ink-900">
            <FileCheck2 className="w-4 h-4 text-teal-dark" />
            Visa status
          </span>
          <Badge tone="teal">No visa needed</Badge>
        </div>
        <p className="text-xs text-ink-600 mt-2">
          Travelling within {data.destination_country_name || "your home country"} — no visa application is required.
        </p>
      </div>
    );
  }

  const guide = data.guide;
  const progress = data.visa_progress || { completed_steps: [], total_steps: 0, status: "not_started" };
  const progressMeta = PROGRESS_LABEL[progress.status] || PROGRESS_LABEL.not_started;
  const reqMeta = guide ? VISA_TYPE_LABEL[guide.visa_required] || VISA_TYPE_LABEL.yes : null;
  const completedSet = new Set(progress.completed_steps || []);
  const officialHost = guide?.official_url ? hostnameOf(guide.official_url) : "";

  return (
    <div className="card p-5 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-lg text-ink-900 flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-teal-dark" />
            Visa guidance
          </h3>
          <p className="text-xs text-ink-500 mt-0.5">
            {data.nationality_name} passport → {data.destination_country_name}
          </p>
        </div>
        <Badge tone={progressMeta.tone}>{progressMeta.label}</Badge>
      </div>

      {error && (
        <p className="text-xs text-sunset-dark flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {error}
        </p>
      )}

      {guide ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {reqMeta && <Badge tone={reqMeta.tone}>{reqMeta.label}</Badge>}
            {guide.processing_time && (
              <span className="inline-flex items-center gap-1 text-ink-600">
                <Clock className="w-3.5 h-3.5" /> {guide.processing_time}
              </span>
            )}
          </div>

          {guide.steps?.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-ink-500">
                <span>Checklist</span>
                <span className="font-mono tabular-nums">
                  {completedSet.size}/{guide.steps.length} done
                </span>
              </div>
              <ul className="space-y-1.5">
                {guide.steps.map((step) => {
                  const done = completedSet.has(step.step_number);
                  const busy = savingStep === step.step_number;
                  return (
                    <li key={step.step_number}>
                      <button
                        type="button"
                        disabled={!canEdit || savingStep !== null}
                        onClick={() => toggleStep(step.step_number, done)}
                        className={`w-full text-left flex items-start gap-2.5 p-2 rounded-xl border transition-colors ${
                          done
                            ? "bg-teal/10 border-teal/30 text-ink-900"
                            : "bg-paper border-sand text-ink-900 hover:border-teal/40"
                        } disabled:cursor-default`}
                      >
                        {busy ? (
                          <Loader2 className="w-4 h-4 text-teal-dark shrink-0 mt-0.5 animate-spin" />
                        ) : done ? (
                          <CheckCircle2 className="w-4 h-4 text-teal-dark shrink-0 mt-0.5" />
                        ) : (
                          <Circle className="w-4 h-4 text-ink-400 shrink-0 mt-0.5" />
                        )}
                        <span className={`text-xs leading-snug ${done ? "line-through text-ink-500" : "text-ink-800"}`}>
                          <span className="font-semibold">{step.step_number}.</span> {step.title}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {guide.official_url && (
            <a
              href={guide.official_url}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal hover:bg-teal-dark text-paper-fixed text-xs font-semibold transition-colors"
            >
              Apply on official website ({officialHost})
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-sand text-2xs text-ink-500">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-teal-dark shrink-0" />
              Verified{" "}
              {guide.last_verified_at
                ? new Date(guide.last_verified_at).toLocaleDateString("en-GB", { dateStyle: "medium" })
                : "recently"}
            </span>
            <Link
              to={`/visa?destination=${encodeURIComponent(data.destination_country_code)}&nationality=${encodeURIComponent(
                data.nationality_code
              )}&trip=${encodeURIComponent(tripId)}`}
              className="inline-flex items-center gap-1 font-semibold text-teal-dark hover:text-teal"
            >
              Full guide <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
        </>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-ink-600 leading-relaxed">{data.message}</p>
          <Link
            to={`/visa?destination=${encodeURIComponent(data.destination_country_code || "")}&nationality=${encodeURIComponent(
              data.nationality_code || "BD"
            )}&trip=${encodeURIComponent(tripId)}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-dark hover:text-teal"
          >
            Open Visa Guide <ArrowRight className="w-3 h-3" />
          </Link>
        </div>
      )}
    </div>
  );
}
