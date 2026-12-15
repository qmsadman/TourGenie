// FR-25.5 / FR-25.12 / FR-25.13 / SE-8 — Official Visa Link Policy & Health Checker.
//
// Enforces that outbound visa application links point only to HTTPS government
// domains (such as .gov, .gov.bd, .go.th) or an explicitly administrator-
// approved authorized visa agency, and provides weekly link reachability checks.
import VisaGuide from "../models/VisaGuide.js";

const DAY_MS = 86400000;
export const VERIFICATION_STALE_DAYS = 90;
export const LINK_CHECK_INTERVAL_DAYS = 7;

// Official government hostname suffixes (e.g. thaievisa.go.th, visa.gov.bd,
// voa.specialbranch.gov.bd, travel.state.gov, indianvisaonline.gov.in).
const GOV_DOMAIN_PATTERNS = [
  /\.gov$/i,
  /\.gov\.[a-z]{2}$/i,
  /\.go\.[a-z]{2}$/i,
  /\.govt\.[a-z]{2}$/i,
  /\.gouv\.[a-z]{2}$/i,
  /\.gob\.[a-z]{2}$/i,
  /\.gv\.[a-z]{2}$/i,
];

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^\[?::1\]?$/,
];

export function isGovernmentHostname(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/\.+$/, "");
  if (!host) return false;
  return GOV_DOMAIN_PATTERNS.some((re) => re.test(host));
}

export function isPrivateHostname(hostname) {
  const host = String(hostname || "").toLowerCase().trim();
  return PRIVATE_HOST_PATTERNS.some((re) => re.test(host));
}

/**
 * Validates an official visa application URL against SE-8 / FR-25.5.
 * Returns { ok, url, hostname, isGovernment, error }.
 */
export function validateOfficialVisaUrl(rawUrl, { authorizedAgency = false, authorizedAgencyName = "", required = true } = {}) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    if (!required) return { ok: true, url: "", hostname: "", isGovernment: false };
    return { ok: false, error: "Official application URL is required." };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Official application URL must be a valid URL." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Official application URL must use HTTPS." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Official application URL cannot contain embedded credentials." };
  }
  if (isPrivateHostname(parsed.hostname)) {
    return { ok: false, error: "Official application URL must point to a public website." };
  }

  const isGov = isGovernmentHostname(parsed.hostname);
  if (!isGov) {
    if (!authorizedAgency || !String(authorizedAgencyName || "").trim()) {
      return {
        ok: false,
        error:
          "Official application links must use a government domain (.gov, .gov.bd, .go.th, etc.) or be marked as a government-authorized visa agency with the agency name.",
      };
    }
  }

  return {
    ok: true,
    url: parsed.toString(),
    hostname: parsed.hostname.toLowerCase(),
    isGovernment: isGov,
  };
}

/**
 * Validates an optional reference/source URL (must be public HTTPS if supplied).
 */
export function validateSourceUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return { ok: true, url: "" };
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Source URL must be a valid URL." };
  }
  if (parsed.protocol !== "https:" || isPrivateHostname(parsed.hostname)) {
    return { ok: false, error: "Source URL must be a public HTTPS URL." };
  }
  return { ok: true, url: parsed.toString() };
}

/** FR-25.13 — true if never verified or verified more than 90 days ago. */
export function isNeedsRecheck(entry, now = new Date()) {
  if (!entry?.last_verified_at) return true;
  const ageDays = (now.getTime() - new Date(entry.last_verified_at).getTime()) / DAY_MS;
  return ageDays > VERIFICATION_STALE_DAYS;
}

export function daysSinceVerified(entry, now = new Date()) {
  if (!entry?.last_verified_at) return null;
  return Math.max(0, Math.floor((now.getTime() - new Date(entry.last_verified_at).getTime()) / DAY_MS));
}

/**
 * Probes one official URL safely with a short timeout.
 * Falls back from HEAD to GET when portals disallow HEAD (405/403).
 */
export async function checkVisaUrl(url, { timeoutMs = 8000 } = {}) {
  const checkedAt = new Date();
  const checked = validateOfficialVisaUrl(url, { authorizedAgency: true, authorizedAgencyName: "check", required: true });
  if (!checked.ok) {
    return { last_checked_at: checkedAt, ok: false, status_code: null, final_url: "", error: checked.error };
  }

  const probe = async (method) => {
    const res = await fetch(checked.url, {
      method,
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "user-agent": "TourGenie-LinkHealthCheck/1.0 (+https://tourgenie.ai)",
        accept: "text/html,application/xhtml+xml,*/*;q=0.8",
      },
    });
    return res;
  };

  try {
    let res = await probe("HEAD");
    if (res.status === 405 || res.status === 403 || res.status === 501) {
      res = await probe("GET");
    }
    const finalUrl = res.url || checked.url;
    // Some government WAFs return 403 to automated probes while actually online;
    // treat 2xx/3xx as healthy and 4xx/5xx as failed so admins can verify.
    const ok = res.status >= 200 && res.status < 400;
    return {
      last_checked_at: checkedAt,
      ok,
      status_code: res.status,
      final_url: finalUrl,
      error: ok ? "" : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      last_checked_at: checkedAt,
      ok: false,
      status_code: null,
      final_url: "",
      error: err?.name === "TimeoutError" ? "Request timed out" : (err?.message || "Failed to connect"),
    };
  }
}

let activeSweep = null;

/**
 * FR-25.12 — Checks published visa links that haven't been checked in 7 days
 * (or all published links when `force` is true). Deduplicates concurrent sweeps.
 */
export async function runWeeklyVisaLinkChecks({ force = false } = {}) {
  if (activeSweep) return activeSweep;

  activeSweep = (async () => {
    const cutoff = new Date(Date.now() - LINK_CHECK_INTERVAL_DAYS * DAY_MS);
    const query = {
      deleted_at: null,
      is_published: true,
      is_active: true,
      official_url: { $gt: "" },
      ...(force
        ? {}
        : {
            $or: [
              { "link_check.last_checked_at": null },
              { "link_check.last_checked_at": { $exists: false } },
              { "link_check.last_checked_at": { $lt: cutoff } },
            ],
          }),
    };

    const due = await VisaGuide.find(query);
    const results = [];
    for (const guide of due) {
      const result = await checkVisaUrl(guide.official_url);
      guide.link_check = result;
      await guide.save();
      results.push({
        id: guide._id,
        destination_country_code: guide.destination_country_code,
        nationality_code: guide.nationality_code,
        official_url: guide.official_url,
        ...result,
      });
    }
    return { checked: results.length, results };
  })().finally(() => {
    activeSweep = null;
  });

  return activeSweep;
}
