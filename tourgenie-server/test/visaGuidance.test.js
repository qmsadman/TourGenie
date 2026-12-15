// FR-25 — Visa Guidance and Official Application Links tests.
//
// Drives the real Express app over HTTP against an isolated test database
// (…/tourgenie_visatest) created and dropped per run.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import "dotenv/config";

let server;
let base;
let User;
let Country;
let Destination;
let Trip;
let TripShare;
let VisaGuide;
let AuditLog;
let NotificationTemplate;
let Notification;
let generateToken;
let sweepNotifications;

before(async () => {
  const uri = process.env.MONGODB_URI;
  assert.ok(uri, "MONGODB_URI must be set to run these tests");
  await mongoose.connect(uri.replace(/\/([^/?]+)(\?|$)/, "/tourgenie_visatest$2"));
  assert.equal(mongoose.connection.name, "tourgenie_visatest");

  ({ default: User } = await import("../src/models/User.js"));
  ({ default: Country } = await import("../src/models/Country.js"));
  ({ default: Destination } = await import("../src/models/Destination.js"));
  ({ default: Trip } = await import("../src/models/Trip.js"));
  ({ default: TripShare } = await import("../src/models/TripShare.js"));
  ({ default: VisaGuide } = await import("../src/models/VisaGuide.js"));
  ({ default: AuditLog } = await import("../src/models/AuditLog.js"));
  ({ default: NotificationTemplate } = await import("../src/models/NotificationTemplate.js"));
  ({ default: Notification } = await import("../src/models/Notification.js"));
  ({ generateToken } = await import("../src/utils/generateToken.js"));
  ({ sweepNotifications } = await import("../src/services/notificationEngine.js"));

  const { default: app } = await import("../src/app.js");
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  await Country.create([
    { name: "Bangladesh", code: "BD", currency: "BDT", pricing_currency: "BDT", is_core: true, is_active: true },
    { name: "Thailand", code: "TH", currency: "THB", pricing_currency: "BDT", is_core: true, is_active: true },
  ]);

  await NotificationTemplate.create({
    code: "visa_reminder_30d",
    type: "visa",
    label: "Visa action needed (30 days before departure)",
    trigger: { event: "visa_reminder", offset_hours: 720 },
    title_template: "Visa reminder for {{destination}}",
    message_template: "Trip departs in {{days}} days. Apply at {{official_url}}",
    severity: "warning",
    icon: "FileCheck2",
    action_url: "/visa?destination={{destination_country_code}}&trip={{trip_id}}",
  });
});

after(async () => {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
  server?.close();
});

async function api(path, { method = "GET", token, body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

test("FR-25.5 / SE-8: admin rejects non-government or non-HTTPS visa URLs and logs audit entries", async () => {
  const admin = await User.create({
    name: "Admin",
    email: "admin@visatest.local",
    role: "admin",
    country: "Bangladesh",
    country_code: "BD",
  });
  const adminToken = generateToken(admin);

  const badHttp = await api("/api/admin/visa-guides", {
    method: "POST",
    token: adminToken,
    body: {
      destination_country_code: "TH",
      destination_country_name: "Thailand",
      nationality_code: "BD",
      nationality_name: "Bangladesh",
      visa_required: "e_visa",
      official_url: "http://www.thaievisa.go.th",
    },
  });
  assert.equal(badHttp.status, 400);

  const badDomain = await api("/api/admin/visa-guides", {
    method: "POST",
    token: adminToken,
    body: {
      destination_country_code: "TH",
      destination_country_name: "Thailand",
      nationality_code: "BD",
      nationality_name: "Bangladesh",
      visa_required: "e_visa",
      official_url: "https://unofficial-visa-agent.example.com",
    },
  });
  assert.equal(badDomain.status, 400);

  // Create unpublished BD -> TH guide with valid .go.th URL
  const created = await api("/api/admin/visa-guides", {
    method: "POST",
    token: adminToken,
    body: {
      destination_country_code: "TH",
      destination_country_name: "Thailand",
      nationality_code: "BD",
      nationality_name: "Bangladesh",
      visa_required: "e_visa",
      official_url: "https://www.thaievisa.go.th",
      processing_time: "About 10 working days",
      steps: [
        { step_number: 1, title: "Register online", description: "Create an account on thaievisa.go.th" },
        { step_number: 2, title: "Pay bank fee", description: "Pay via designated bank channel" },
      ],
      is_published: false,
    },
  });
  assert.equal(created.status, 201);
  const guideId = created.data.visa_guide._id;

  // Unpublished guides are hidden from public lookup
  const hidden = await api("/api/visa/guide?destination_country=TH&nationality=BD");
  assert.equal(hidden.status, 200);
  assert.equal(hidden.data.found, false);
  assert.equal(hidden.data.guide, null);

  // Publish guide and confirm audit log
  const pub = await api(`/api/admin/visa-guides/${guideId}/publish`, {
    method: "POST",
    token: adminToken,
  });
  assert.equal(pub.status, 200);
  assert.equal(pub.data.visa_guide.is_published, true);

  const logs = await AuditLog.find({ entity_type: "VisaGuide", entity_id: guideId }).lean();
  assert.ok(logs.some((l) => l.action === "visa.create"));
  assert.ok(logs.some((l) => l.action === "visa.publish"));
});

test("FR-25.2 / FR-25.4: public guest lookup returns Thailand e-Visa and domestic 'No visa needed'", async () => {
  const thRes = await api("/api/visa/guide?destination_country=TH&nationality=BD");
  assert.equal(thRes.status, 200);
  assert.equal(thRes.data.found, true);
  assert.equal(thRes.data.domestic, false);
  assert.equal(thRes.data.official_url, "https://www.thaievisa.go.th/");
  assert.equal(thRes.data.guide.steps.length, 2);
  assert.ok(thRes.data.disclaimer.includes("destination government"));

  const domRes = await api("/api/visa/guide?destination_country=BD&nationality=BD");
  assert.equal(domRes.status, 200);
  assert.equal(domRes.data.found, true);
  assert.equal(domRes.data.domestic, true);
  assert.equal(domRes.data.visa_required, "no");
  assert.equal(domRes.data.message, "No visa needed");
  assert.equal(domRes.data.official_url, null);
  assert.equal(domRes.data.guide, null);
});

test("FR-25.9 / FR-25.10: trip checklist progress, sharing roles, and 30-day notification", async () => {
  const owner = await User.create({
    name: "Owner",
    email: "owner@visatest.local",
    country: "Bangladesh",
    country_code: "BD",
  });
  const viewer = await User.create({
    name: "Viewer",
    email: "viewer@visatest.local",
    country: "Bangladesh",
    country_code: "BD",
  });

  const bangkok = await Destination.create({
    slug: "bangkok",
    name: "Bangkok",
    country: "Thailand",
    country_code: "TH",
    type: "metro",
    is_international: true,
    is_active: true,
  });

  const in10Days = new Date(Date.now() + 10 * 86400000);
  const in15Days = new Date(Date.now() + 15 * 86400000);
  const trip = await Trip.create({
    user_id: owner._id,
    origin: "Dhaka",
    destination: "Bangkok",
    destination_id: bangkok._id,
    country_code: "TH",
    start_date: in10Days,
    end_date: in15Days,
    travelers: 2,
    budget: 80000,
    status: "planned",
  });

  await TripShare.create({
    trip_id: trip._id,
    owner_id: owner._id,
    invited_email: viewer.email,
    shared_with_user_id: viewer._id,
    role: "viewer",
    status: "accepted",
    token: "visa_test_share_token",
  });

  const ownerToken = generateToken(owner);
  const viewerToken = generateToken(viewer);

  // Viewer cannot mutate visa checklist
  const viewerPatch = await api(`/api/trips/${trip._id}/visa-progress`, {
    method: "PATCH",
    token: viewerToken,
    body: { step_number: 1, done: true },
  });
  assert.equal(viewerPatch.status, 404);

  // Owner marks step 1 -> in_progress
  const step1 = await api(`/api/trips/${trip._id}/visa-progress`, {
    method: "PATCH",
    token: ownerToken,
    body: { step_number: 1, done: true },
  });
  assert.equal(step1.status, 200);
  assert.equal(step1.data.visa_progress.status, "in_progress");
  assert.deepEqual(step1.data.visa_progress.completed_steps, [1]);

  // 30-day visa reminder fires while not done, carrying the official portal link
  await sweepNotifications(owner._id);
  const notifs = await Notification.find({ user_id: owner._id, trip_id: trip._id, type: "visa" }).lean();
  assert.equal(notifs.length, 1);
  assert.ok(notifs[0].message.includes("thaievisa.go.th"));

  // Owner completes step 2 -> done
  const step2 = await api(`/api/trips/${trip._id}/visa-progress`, {
    method: "PATCH",
    token: ownerToken,
    body: { step_number: 2, done: true },
  });
  assert.equal(step2.status, 200);
  assert.equal(step2.data.visa_progress.status, "done");
});

test("FR-25.13: admin list flags entries older than 90 days with needs_recheck", async () => {
  const admin = await User.findOne({ email: "admin@visatest.local" });
  const adminToken = generateToken(admin);

  await VisaGuide.create({
    destination_country_code: "BD",
    destination_country_name: "Bangladesh",
    nationality_code: "*",
    nationality_name: "Foreign Visitors",
    visa_required: "yes",
    official_url: "https://www.visa.gov.bd",
    last_verified_at: new Date(Date.now() - 120 * 86400000),
    is_published: true,
    is_active: true,
  });

  const res = await api("/api/admin/visa-guides?needs_recheck=true", { token: adminToken });
  assert.equal(res.status, 200);
  assert.equal(res.data.rows.length, 1);
  assert.equal(res.data.rows[0].needs_recheck, true);
  assert.ok(res.data.rows[0].days_since_verified >= 119);
});
