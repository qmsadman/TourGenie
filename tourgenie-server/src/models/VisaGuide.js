// FR-25 — Visa Guidance and Official Application Links.
//
// Stores curated visa guidance per destination country and traveller nationality.
// TourGenie only explains the process and links out to official government
// portals (or administrator-approved authorized visa agencies); it never
// collects passport scans for visas, takes visa fees, or processes applications.
import mongoose from "mongoose";
import { TIMESTAMPS, withSoftDelete } from "./_shared.js";

const visaStepSchema = new mongoose.Schema(
  {
    step_number: { type: Number, required: true, min: 1 },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, required: true, trim: true, maxlength: 1000 },
  },
  { _id: false }
);

const linkCheckSchema = new mongoose.Schema(
  {
    last_checked_at: { type: Date, default: null },
    ok: { type: Boolean, default: null },
    status_code: { type: Number, default: null },
    final_url: { type: String, default: "" },
    error: { type: String, default: "" },
  },
  { _id: false }
);

const visaGuideSchema = new mongoose.Schema(
  {
    destination_country_code: { type: String, required: true, uppercase: true, trim: true, minlength: 2, maxlength: 2 },
    destination_country_name: { type: String, required: true, trim: true, maxlength: 80 },

    // Two-letter ISO code (e.g. "BD", "TH") or "*" as the default fallback for
    // foreign nationals when no passport-specific entry exists.
    nationality_code: { type: String, required: true, uppercase: true, trim: true, maxlength: 2 },
    nationality_name: { type: String, required: true, trim: true, maxlength: 80 },

    visa_required: {
      type: String,
      enum: ["yes", "no", "on_arrival", "e_visa"],
      required: true,
    },
    visa_types: { type: [String], default: [] },
    steps: { type: [visaStepSchema], default: [] },
    documents_required: { type: [String], default: [] },

    indicative_fee: { type: Number, default: 0, min: 0 },
    fee_currency: { type: String, default: "BDT", uppercase: true, trim: true, maxlength: 6 },
    fee_note: { type: String, default: "", trim: true, maxlength: 240 },
    processing_time: { type: String, default: "", trim: true, maxlength: 160 },
    validity: { type: String, default: "", trim: true, maxlength: 160 },
    payment_method: { type: String, default: "", trim: true, maxlength: 300 },

    // FR-25.5 / SE-8 — must be an https URL to a government domain or an
    // admin-approved authorized visa agency. Empty only when visa_required === "no".
    official_url: { type: String, default: "", trim: true, maxlength: 500 },
    authorized_agency: { type: Boolean, default: false },
    authorized_agency_name: { type: String, default: "", trim: true, maxlength: 140 },
    source_url: { type: String, default: "", trim: true, maxlength: 500 },

    summary: { type: String, default: "", trim: true, maxlength: 600 },
    notes: { type: String, default: "", trim: true, maxlength: 1000 },

    last_verified_at: { type: Date, default: null },
    is_published: { type: Boolean, default: false },
    approved_by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    approved_at: { type: Date, default: null },
    is_active: { type: Boolean, default: true },

    // FR-25.12 — weekly link health check metadata.
    link_check: { type: linkCheckSchema, default: () => ({}) },
  },
  TIMESTAMPS
);

visaGuideSchema.index(
  { destination_country_code: 1, nationality_code: 1 },
  { unique: true, partialFilterExpression: { deleted_at: null } }
);
visaGuideSchema.index({ is_published: 1, is_active: 1, deleted_at: 1 });
visaGuideSchema.index({ last_verified_at: 1 });

withSoftDelete(visaGuideSchema);

export default mongoose.model("VisaGuide", visaGuideSchema);
