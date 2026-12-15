// FR-25.11 / FR-25.12 / FR-25.13 — Admin Visa Catalogue Management.
import VisaGuide from "../models/VisaGuide.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parseListQuery, paginate } from "../utils/adminList.js";
import { recordAudit, diffFields } from "../services/auditLog.js";
import {
  validateOfficialVisaUrl,
  validateSourceUrl,
  isNeedsRecheck,
  daysSinceVerified,
  checkVisaUrl,
  runWeeklyVisaLinkChecks,
  VERIFICATION_STALE_DAYS,
} from "../services/visaLinkPolicy.js";

const AUDIT_FIELDS = [
  "destination_country_code",
  "destination_country_name",
  "nationality_code",
  "nationality_name",
  "visa_required",
  "visa_types",
  "steps",
  "documents_required",
  "indicative_fee",
  "fee_currency",
  "fee_note",
  "processing_time",
  "validity",
  "payment_method",
  "official_url",
  "authorized_agency",
  "authorized_agency_name",
  "source_url",
  "summary",
  "notes",
  "last_verified_at",
  "is_published",
  "is_active",
];

function sanitizeSteps(rawSteps) {
  if (!Array.isArray(rawSteps)) return [];
  return rawSteps
    .map((s, idx) => ({
      step_number: Number(s?.step_number) || idx + 1,
      title: String(s?.title || "").trim(),
      description: String(s?.description || "").trim(),
    }))
    .filter((s) => s.title && s.description)
    .sort((a, b) => a.step_number - b.step_number)
    .map((s, idx) => ({ ...s, step_number: idx + 1 }));
}

function sanitizeStringList(value) {
  if (Array.isArray(value)) return value.map((v) => String(v || "").trim()).filter(Boolean);
  if (typeof value === "string") return value.split("\n").map((v) => v.trim()).filter(Boolean);
  return [];
}

function decorate(doc) {
  return {
    ...doc,
    needs_recheck: isNeedsRecheck(doc),
    days_since_verified: daysSinceVerified(doc),
  };
}

function pickVisaBody(body = {}) {
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);

  if (has("destination_country_code")) {
    out.destination_country_code = String(body.destination_country_code || "").trim().toUpperCase();
  }
  if (has("destination_country_name")) {
    out.destination_country_name = String(body.destination_country_name || "").trim();
  }
  if (has("nationality_code")) {
    out.nationality_code = String(body.nationality_code || "").trim().toUpperCase();
  }
  if (has("nationality_name")) {
    out.nationality_name = String(body.nationality_name || "").trim();
  }
  if (has("visa_required")) out.visa_required = String(body.visa_required || "").trim();
  if (has("visa_types")) out.visa_types = sanitizeStringList(body.visa_types);
  if (has("steps")) out.steps = sanitizeSteps(body.steps);
  if (has("documents_required")) out.documents_required = sanitizeStringList(body.documents_required);
  if (has("indicative_fee")) out.indicative_fee = Math.max(0, Number(body.indicative_fee) || 0);
  if (has("fee_currency")) out.fee_currency = String(body.fee_currency || "BDT").trim().toUpperCase();
  if (has("fee_note")) out.fee_note = String(body.fee_note || "").trim();
  if (has("processing_time")) out.processing_time = String(body.processing_time || "").trim();
  if (has("validity")) out.validity = String(body.validity || "").trim();
  if (has("payment_method")) out.payment_method = String(body.payment_method || "").trim();
  if (has("official_url")) out.official_url = String(body.official_url || "").trim();
  if (has("authorized_agency")) out.authorized_agency = Boolean(body.authorized_agency);
  if (has("authorized_agency_name")) out.authorized_agency_name = String(body.authorized_agency_name || "").trim();
  if (has("source_url")) out.source_url = String(body.source_url || "").trim();
  if (has("summary")) out.summary = String(body.summary || "").trim();
  if (has("notes")) out.notes = String(body.notes || "").trim();
  if (has("is_active")) out.is_active = Boolean(body.is_active);
  if (has("is_published")) out.is_published = Boolean(body.is_published);
  if (has("last_verified_at")) {
    out.last_verified_at = body.last_verified_at ? new Date(body.last_verified_at) : null;
  }
  return out;
}

function guideLabel(g) {
  return `${g.nationality_code} → ${g.destination_country_code} (${g.destination_country_name})`;
}

// GET /api/admin/visa-guides
export const listVisaGuides = asyncHandler(async (req, res) => {
  const { filter, sort, skip, limit, page } = parseListQuery(req.query, {
    searchFields: [
      "destination_country_code",
      "destination_country_name",
      "nationality_code",
      "nationality_name",
      "official_url",
      "summary",
    ],
    allowedSort: ["created_at", "destination_country_name", "nationality_name", "last_verified_at", "is_published"],
    defaultSort: "destination_country_name",
  });

  if (req.query.deleted === "true") filter.deleted_at = { $ne: null };
  else filter.deleted_at = null;

  if (req.query.published === "true") filter.is_published = true;
  if (req.query.published === "false") filter.is_published = false;

  if (req.query.destination_country_code) {
    filter.destination_country_code = String(req.query.destination_country_code).toUpperCase().trim();
  }
  if (req.query.broken_link === "true") {
    filter["link_check.ok"] = false;
  }
  if (req.query.needs_recheck === "true") {
    const staleCutoff = new Date(Date.now() - VERIFICATION_STALE_DAYS * 86400000);
    filter.$and = [
      ...(filter.$and || []),
      { $or: [{ last_verified_at: null }, { last_verified_at: { $lt: staleCutoff } }] },
    ];
  }

  const result = await paginate(VisaGuide, { filter, sort, skip, limit, page }, (q) =>
    q.populate("approved_by", "name email")
  );

  res.json({
    ...result,
    rows: result.rows.map(decorate),
  });
});

// POST /api/admin/visa-guides
export const createVisaGuide = asyncHandler(async (req, res) => {
  const data = pickVisaBody(req.body);
  if (!data.destination_country_code || !data.destination_country_name || !data.nationality_code || !data.nationality_name || !data.visa_required) {
    return res.status(400).json({ message: "Destination country, nationality and visa requirement are required." });
  }

  const urlCheck = validateOfficialVisaUrl(data.official_url, {
    authorizedAgency: Boolean(data.authorized_agency),
    authorizedAgencyName: data.authorized_agency_name,
    required: data.visa_required !== "no",
  });
  if (!urlCheck.ok) return res.status(400).json({ message: urlCheck.error });
  data.official_url = urlCheck.url;

  const srcCheck = validateSourceUrl(data.source_url);
  if (!srcCheck.ok) return res.status(400).json({ message: srcCheck.error });
  data.source_url = srcCheck.url;

  if (data.is_published) {
    data.approved_by = req.user._id;
    data.approved_at = new Date();
    data.last_verified_at ||= new Date();
  }

  const created = await VisaGuide.create(data);
  await recordAudit(req, {
    action: "visa.create",
    entity_type: "VisaGuide",
    entity_id: created._id,
    entity_label: guideLabel(created),
    after: {
      visa_required: created.visa_required,
      official_url: created.official_url,
      is_published: created.is_published,
    },
  });

  res.status(201).json({ visa_guide: decorate(created.toObject()) });
});

// PATCH /api/admin/visa-guides/:id
export const updateVisaGuide = asyncHandler(async (req, res) => {
  const guide = await VisaGuide.findOne({ _id: req.params.id, deleted_at: null });
  if (!guide) return res.status(404).json({ message: "Visa guide not found" });

  const before = guide.toObject();
  const patch = pickVisaBody(req.body);

  const nextVisaReq = patch.visa_required ?? guide.visa_required;
  const nextUrl = patch.official_url !== undefined ? patch.official_url : guide.official_url;
  const nextAgency = patch.authorized_agency !== undefined ? patch.authorized_agency : guide.authorized_agency;
  const nextAgencyName =
    patch.authorized_agency_name !== undefined ? patch.authorized_agency_name : guide.authorized_agency_name;

  const urlCheck = validateOfficialVisaUrl(nextUrl, {
    authorizedAgency: Boolean(nextAgency),
    authorizedAgencyName: nextAgencyName,
    required: nextVisaReq !== "no",
  });
  if (!urlCheck.ok) return res.status(400).json({ message: urlCheck.error });
  if (patch.official_url !== undefined) patch.official_url = urlCheck.url;

  if (patch.source_url !== undefined) {
    const srcCheck = validateSourceUrl(patch.source_url);
    if (!srcCheck.ok) return res.status(400).json({ message: srcCheck.error });
    patch.source_url = srcCheck.url;
  }

  if (patch.is_published === true && !guide.is_published) {
    patch.approved_by = req.user._id;
    patch.approved_at = new Date();
    patch.last_verified_at ||= guide.last_verified_at || new Date();
  }

  Object.assign(guide, patch);
  // Changing official_url clears stale link check until re-probed.
  if (patch.official_url !== undefined && patch.official_url !== before.official_url) {
    guide.link_check = { last_checked_at: null, ok: null, status_code: null, final_url: "", error: "" };
  }
  await guide.save();

  const after = guide.toObject();
  const diff = diffFields(before, after, AUDIT_FIELDS);
  await recordAudit(req, {
    action: "visa.update",
    entity_type: "VisaGuide",
    entity_id: guide._id,
    entity_label: guideLabel(guide),
    before: diff.before,
    after: diff.after,
  });

  res.json({ visa_guide: decorate(after) });
});

// POST /api/admin/visa-guides/:id/publish
export const publishVisaGuide = asyncHandler(async (req, res) => {
  const guide = await VisaGuide.findOne({ _id: req.params.id, deleted_at: null });
  if (!guide) return res.status(404).json({ message: "Visa guide not found" });

  const urlCheck = validateOfficialVisaUrl(guide.official_url, {
    authorizedAgency: Boolean(guide.authorized_agency),
    authorizedAgencyName: guide.authorized_agency_name,
    required: guide.visa_required !== "no",
  });
  if (!urlCheck.ok) return res.status(400).json({ message: urlCheck.error });

  const before = { is_published: guide.is_published, approved_at: guide.approved_at };
  guide.is_published = true;
  guide.approved_by = req.user._id;
  guide.approved_at = new Date();
  guide.last_verified_at ||= new Date();
  await guide.save();

  await recordAudit(req, {
    action: "visa.publish",
    entity_type: "VisaGuide",
    entity_id: guide._id,
    entity_label: guideLabel(guide),
    before,
    after: { is_published: true, approved_at: guide.approved_at },
  });

  res.json({ visa_guide: decorate(guide.toObject()) });
});

// POST /api/admin/visa-guides/:id/unpublish
export const unpublishVisaGuide = asyncHandler(async (req, res) => {
  const guide = await VisaGuide.findOne({ _id: req.params.id, deleted_at: null });
  if (!guide) return res.status(404).json({ message: "Visa guide not found" });

  const before = { is_published: guide.is_published };
  guide.is_published = false;
  await guide.save();

  await recordAudit(req, {
    action: "visa.unpublish",
    entity_type: "VisaGuide",
    entity_id: guide._id,
    entity_label: guideLabel(guide),
    before,
    after: { is_published: false },
  });

  res.json({ visa_guide: decorate(guide.toObject()) });
});

// POST /api/admin/visa-guides/:id/verify — marks verified now and checks the official URL.
export const verifyVisaGuide = asyncHandler(async (req, res) => {
  const guide = await VisaGuide.findOne({ _id: req.params.id, deleted_at: null });
  if (!guide) return res.status(404).json({ message: "Visa guide not found" });

  const before = { last_verified_at: guide.last_verified_at, link_check: guide.link_check };
  guide.last_verified_at = new Date();
  guide.approved_by = req.user._id;
  guide.approved_at ||= guide.last_verified_at;
  if (guide.official_url) {
    guide.link_check = await checkVisaUrl(guide.official_url);
  }
  await guide.save();

  await recordAudit(req, {
    action: "visa.verify",
    entity_type: "VisaGuide",
    entity_id: guide._id,
    entity_label: guideLabel(guide),
    before,
    after: { last_verified_at: guide.last_verified_at, link_check: guide.link_check },
  });

  res.json({ visa_guide: decorate(guide.toObject()) });
});

// DELETE /api/admin/visa-guides/:id (soft delete)
export const deleteVisaGuide = asyncHandler(async (req, res) => {
  const guide = await VisaGuide.findOne({ _id: req.params.id, deleted_at: null });
  if (!guide) return res.status(404).json({ message: "Visa guide not found" });

  guide.deleted_at = new Date();
  guide.deleted_by = req.user._id;
  guide.is_published = false;
  guide.is_active = false;
  await guide.save();

  await recordAudit(req, {
    action: "visa.delete",
    entity_type: "VisaGuide",
    entity_id: guide._id,
    entity_label: guideLabel(guide),
    before: { is_published: true, is_active: true },
    after: { deleted_at: guide.deleted_at },
  });

  res.json({ message: "Visa guide deleted" });
});

// POST /api/admin/visa-guides/:id/restore
export const restoreVisaGuide = asyncHandler(async (req, res) => {
  const guide = await VisaGuide.findOne({ _id: req.params.id, deleted_at: { $ne: null } });
  if (!guide) return res.status(404).json({ message: "Deleted visa guide not found" });

  guide.deleted_at = null;
  guide.deleted_by = null;
  guide.is_active = true;
  await guide.save();

  await recordAudit(req, {
    action: "visa.restore",
    entity_type: "VisaGuide",
    entity_id: guide._id,
    entity_label: guideLabel(guide),
    after: { deleted_at: null, is_active: true },
  });

  res.json({ visa_guide: decorate(guide.toObject()) });
});

// POST /api/admin/visa-guides/check-links — runs live check across all published official URLs.
export const checkAllVisaLinks = asyncHandler(async (req, res) => {
  const summary = await runWeeklyVisaLinkChecks({ force: true });
  await recordAudit(req, {
    action: "visa.check_links",
    entity_type: "VisaGuide",
    entity_label: `Checked ${summary.checked} published official visa link(s)`,
    after: {
      checked: summary.checked,
      failed: summary.results.filter((r) => !r.ok).length,
    },
  });
  res.json(summary);
});
