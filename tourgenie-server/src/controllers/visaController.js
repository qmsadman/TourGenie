// FR-25 — Public Visa Guidance & Trip Visa Checklist controller.
import Country from "../models/Country.js";
import VisaGuide from "../models/VisaGuide.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { resolveTrip, VIEW, EDIT } from "../services/tripAccess.js";
import {
  buildVisaGuidancePayload,
  resolveTripCountries,
  computeVisaStatus,
  VISA_ADVISORY_NOTICE,
} from "../services/visaService.js";

// Available countries for the passport & destination pickers (FR-25.2 / FR-25.3).
export const listVisaCountries = asyncHandler(async (req, res) => {
  const [countries, publishedGuides] = await Promise.all([
    Country.find({ is_active: true, deleted_at: null }).sort({ is_core: -1, name: 1 }).lean(),
    VisaGuide.find({ is_published: true, is_active: true, deleted_at: null })
      .select("destination_country_code destination_country_name nationality_code nationality_name visa_required last_verified_at")
      .lean(),
  ]);

  const map = new Map(countries.map((c) => [c.code, { code: c.code, name: c.name, is_core: Boolean(c.is_core) }]));
  for (const g of publishedGuides) {
    if (g.destination_country_code && !map.has(g.destination_country_code)) {
      map.set(g.destination_country_code, {
        code: g.destination_country_code,
        name: g.destination_country_name,
        is_core: false,
      });
    }
    if (g.nationality_code && g.nationality_code !== "*" && !map.has(g.nationality_code)) {
      map.set(g.nationality_code, {
        code: g.nationality_code,
        name: g.nationality_name,
        is_core: false,
      });
    }
  }

  const list = [...map.values()].sort((a, b) => Number(b.is_core) - Number(a.is_core) || a.name.localeCompare(b.name));
  res.json({ countries: list });
});

// Public lookup: GET /api/visa/guide?destination_country=TH&nationality=BD
export const getVisaGuide = asyncHandler(async (req, res) => {
  const destinationCountry = req.query.destination_country || req.query.destination || req.query.to || "";
  const nationality = req.query.nationality || req.query.from || req.user?.country_code || "BD";

  const payload = await buildVisaGuidancePayload({ destinationCountry, nationality });
  res.json(payload);
});

// Public list of published guides (optionally filtered by destination_country or nationality).
export const listPublishedVisaGuides = asyncHandler(async (req, res) => {
  const filter = { is_published: true, is_active: true, deleted_at: null };
  if (req.query.destination_country) {
    filter.destination_country_code = String(req.query.destination_country).toUpperCase().trim();
  }
  if (req.query.nationality) {
    const nat = String(req.query.nationality).toUpperCase().trim();
    filter.nationality_code = { $in: [nat, "*"] };
  }

  const guides = await VisaGuide.find(filter)
    .select(
      "destination_country_code destination_country_name nationality_code nationality_name visa_required visa_types processing_time validity indicative_fee fee_currency official_url authorized_agency authorized_agency_name summary last_verified_at"
    )
    .sort({ destination_country_name: 1, nationality_name: 1 })
    .lean();

  res.json({
    guides: guides.map((g) => ({
      ...g,
      official_url: g.visa_required === "no" ? null : g.official_url || null,
    })),
    disclaimer: VISA_ADVISORY_NOTICE,
  });
});

// Trip-scoped read: GET /api/trips/:id/visa
export const getTripVisa = asyncHandler(async (req, res) => {
  const { trip, role } = await resolveTrip(req.params.id, req.user._id, {
    level: VIEW,
    populate: [
      ["destination_id", "country country_code name"],
      ["origin_destination_id", "country country_code name"],
    ],
    lean: true,
  });
  if (!trip) return res.status(404).json({ message: "Trip not found" });

  const { destinationCountryCode, nationalityCode } = await resolveTripCountries(
    trip,
    req.query.nationality || req.user?.country_code || "BD"
  );

  const payload = await buildVisaGuidancePayload({
    destinationCountry: destinationCountryCode,
    nationality: nationalityCode,
  });

  const totalSteps = payload.guide?.steps?.length || 0;
  const completedSteps = (trip.visa_progress?.completed_steps || []).filter((n) =>
    payload.guide?.steps?.some((s) => s.step_number === n)
  );
  const status = payload.domestic
    ? "not_needed"
    : computeVisaStatus(completedSteps, totalSteps);

  res.json({
    ...payload,
    trip_id: trip._id,
    role,
    visa_progress: {
      completed_steps: completedSteps,
      total_steps: totalSteps,
      status,
      updated_at: trip.visa_progress?.updated_at || null,
    },
  });
});

// Trip-scoped checklist update: PATCH /api/trips/:id/visa-progress (FR-25.9)
export const updateTripVisaProgress = asyncHandler(async (req, res) => {
  const { trip, role } = await resolveTrip(req.params.id, req.user._id, {
    level: EDIT,
    populate: [
      ["destination_id", "country country_code name"],
      ["origin_destination_id", "country country_code name"],
    ],
  });
  if (!trip) return res.status(404).json({ message: "Trip not found" });

  const { destinationCountryCode, nationalityCode } = await resolveTripCountries(
    trip,
    req.body?.nationality || req.user?.country_code || "BD"
  );

  const payload = await buildVisaGuidancePayload({
    destinationCountry: destinationCountryCode,
    nationality: nationalityCode,
  });

  if (payload.domestic) {
    return res.status(400).json({ message: "No visa is needed for a domestic trip." });
  }
  if (!payload.guide) {
    return res.status(404).json({ message: "No published visa guide found for this trip." });
  }

  const validSteps = new Set((payload.guide.steps || []).map((s) => s.step_number));
  let nextSteps;

  if (Array.isArray(req.body?.completed_steps)) {
    nextSteps = [...new Set(req.body.completed_steps.map(Number).filter((n) => validSteps.has(n)))].sort(
      (a, b) => a - b
    );
  } else if (req.body?.step_number != null) {
    const stepNum = Number(req.body.step_number);
    if (!validSteps.has(stepNum)) {
      return res.status(400).json({ message: "Invalid visa step number" });
    }
    const existing = new Set((trip.visa_progress?.completed_steps || []).filter((n) => validSteps.has(n)));
    if (req.body.done === false) existing.delete(stepNum);
    else existing.add(stepNum);
    nextSteps = [...existing].sort((a, b) => a - b);
  } else {
    return res.status(400).json({ message: "Provide completed_steps or step_number" });
  }

  const totalSteps = validSteps.size;
  const status = computeVisaStatus(nextSteps, totalSteps);

  trip.visa_progress = {
    guide_id: payload.guide.id,
    completed_steps: nextSteps,
    status,
    updated_at: new Date(),
  };
  await trip.save();

  res.json({
    trip_id: trip._id,
    role,
    visa_progress: {
      completed_steps: nextSteps,
      total_steps: totalSteps,
      status,
      updated_at: trip.visa_progress.updated_at,
    },
  });
});
