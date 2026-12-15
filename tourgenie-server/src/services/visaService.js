// FR-25 — Shared Visa Guidance lookup & trip progress helpers.
import Country from "../models/Country.js";
import Destination from "../models/Destination.js";
import VisaGuide from "../models/VisaGuide.js";

export const VISA_ADVISORY_NOTICE =
  "Visa rules, fees and processing times are set by the destination government and may change without notice. TourGenie gives guidance only and does not process applications — confirm all requirements on the official website before applying.";

function escapeRegex(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Resolves a country input (2-letter code, country name, or destination slug/name)
 * into `{ code, name }`. Returns null if unknown.
 */
export async function resolveCountryCode(input) {
  const raw = String(input || "").trim();
  if (!raw) return null;

  if (/^[a-z]{2}$/i.test(raw)) {
    const code = raw.toUpperCase();
    const country = await Country.findOne({ code, deleted_at: null }).select("code name").lean();
    if (country) return { code: country.code, name: country.name };
    const dest = await Destination.findOne({ country_code: code, deleted_at: null }).select("country_code country").lean();
    if (dest) return { code: dest.country_code, name: dest.country };
    return { code, name: code };
  }

  const exact = new RegExp(`^${escapeRegex(raw)}$`, "i");
  const country = await Country.findOne({ name: exact, deleted_at: null }).select("code name").lean();
  if (country) return { code: country.code, name: country.name };

  const dest = await Destination.findOne({
    deleted_at: null,
    $or: [{ slug: raw.toLowerCase() }, { name: exact }, { country: exact }, { aliases: exact }],
  })
    .select("country_code country")
    .lean();
  if (dest?.country_code) return { code: dest.country_code, name: dest.country };

  return null;
}

/**
 * Resolves the destination country and origin country for a Trip document.
 */
export async function resolveTripCountries(trip, userCountryCode = "BD") {
  const destCode =
    trip?.country_code ||
    trip?.destination_id?.country_code ||
    (await resolveCountryCode(trip?.destination))?.code ||
    null;

  let originCode = trip?.origin_destination_id?.country_code || null;
  if (!originCode && trip?.origin) {
    originCode = (await resolveCountryCode(trip.origin))?.code || null;
  }
  const nationalityCode = String(userCountryCode || originCode || "BD").toUpperCase();

  return {
    destinationCountryCode: destCode ? destCode.toUpperCase() : null,
    originCountryCode: originCode ? originCode.toUpperCase() : nationalityCode,
    nationalityCode,
  };
}

/**
 * Finds the best matching published VisaGuide for (destinationCountryCode, nationalityCode).
 * Returns null if none is published. Never returns unpublished or deleted rows.
 */
export async function findPublishedVisaGuide(destinationCountryCode, nationalityCode) {
  const dest = String(destinationCountryCode || "").toUpperCase().trim();
  const nat = String(nationalityCode || "BD").toUpperCase().trim();
  if (!dest) return null;

  const exact = await VisaGuide.findOne({
    destination_country_code: dest,
    nationality_code: nat,
    is_published: true,
    is_active: true,
    deleted_at: null,
  }).lean();
  if (exact) return exact;

  return VisaGuide.findOne({
    destination_country_code: dest,
    nationality_code: "*",
    is_published: true,
    is_active: true,
    deleted_at: null,
  }).lean();
}

export function computeVisaStatus(completedSteps = [], totalSteps = 0) {
  const count = Array.isArray(completedSteps) ? completedSteps.length : 0;
  if (count <= 0) return "not_started";
  if (totalSteps > 0 && count >= totalSteps) return "done";
  return "in_progress";
}

/**
 * Formats a public VisaGuide response (FR-25.4 domestic check + FR-25.7 notice).
 */
export async function buildVisaGuidancePayload({ destinationCountry, nationality }) {
  const dest = await resolveCountryCode(destinationCountry);
  const nat = (await resolveCountryCode(nationality)) || { code: "BD", name: "Bangladesh" };

  if (!dest) {
    return {
      found: false,
      domestic: false,
      nationality_code: nat.code,
      nationality_name: nat.name,
      destination_country_code: null,
      destination_country_name: "",
      visa_required: null,
      message: "Choose a supported destination country to view visa guidance.",
      guide: null,
      disclaimer: VISA_ADVISORY_NOTICE,
    };
  }

  // FR-25.4 — Domestic trips show "No visa needed" and never an application link.
  if (dest.code === nat.code) {
    return {
      found: true,
      domestic: true,
      nationality_code: nat.code,
      nationality_name: nat.name,
      destination_country_code: dest.code,
      destination_country_name: dest.name,
      visa_required: "no",
      message: "No visa needed",
      official_url: null,
      guide: null,
      disclaimer: VISA_ADVISORY_NOTICE,
    };
  }

  const guide = await findPublishedVisaGuide(dest.code, nat.code);
  if (!guide) {
    return {
      found: false,
      domestic: false,
      nationality_code: nat.code,
      nationality_name: nat.name,
      destination_country_code: dest.code,
      destination_country_name: dest.name,
      visa_required: null,
      message: `No published visa guide is available yet for ${nat.name} passport holders travelling to ${dest.name}. Check your nearest ${dest.name} embassy or consulate website.`,
      official_url: null,
      guide: null,
      disclaimer: VISA_ADVISORY_NOTICE,
    };
  }

  // Defensive FR-25.4 / SE-8 guard: if visa_required is "no", omit any URL.
  const safeGuide = {
    id: guide._id,
    destination_country_code: guide.destination_country_code,
    destination_country_name: guide.destination_country_name,
    nationality_code: guide.nationality_code,
    nationality_name: guide.nationality_name,
    visa_required: guide.visa_required,
    visa_types: guide.visa_types || [],
    steps: [...(guide.steps || [])].sort((a, b) => a.step_number - b.step_number),
    documents_required: guide.documents_required || [],
    indicative_fee: guide.indicative_fee ?? 0,
    fee_currency: guide.fee_currency || "BDT",
    fee_note: guide.fee_note || "",
    processing_time: guide.processing_time || "",
    validity: guide.validity || "",
    payment_method: guide.payment_method || "",
    official_url: guide.visa_required === "no" ? null : guide.official_url || null,
    authorized_agency: Boolean(guide.authorized_agency),
    authorized_agency_name: guide.authorized_agency_name || "",
    source_url: guide.source_url || "",
    summary: guide.summary || "",
    notes: guide.notes || "",
    last_verified_at: guide.last_verified_at,
  };

  return {
    found: true,
    domestic: false,
    nationality_code: nat.code,
    nationality_name: nat.name,
    destination_country_code: dest.code,
    destination_country_name: dest.name,
    visa_required: safeGuide.visa_required,
    official_url: safeGuide.official_url,
    guide: safeGuide,
    disclaimer: VISA_ADVISORY_NOTICE,
  };
}
