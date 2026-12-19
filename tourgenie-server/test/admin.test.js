// The admin console's backend, asked over HTTP: who may use it, the password
// re-check before sensitive changes, moderation, reports and settings.
//
// Runs the real app against its own database (…/tourgenie_admintest),
// created and dropped per run, so it never touches real data.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { resetTestDatabase } from "./helpers/testDatabase.js";
import { signUp } from "./helpers/accounts.js";
import "dotenv/config";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET ||= "test-secret-for-the-admin-suite";

let server;
let base;
let owner;
let traveller;
let newcomer;

async function call(method, path, body, token, headers = {}) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const register = async (name, email) =>
  await signUp(call, { name, email, password: "secret12" });

before(async () => {
  const uri = process.env.MONGODB_URI;
  assert.ok(uri, "MONGODB_URI must be set to run these tests");
  await mongoose.connect(uri.replace(/\/([^/?]+)(\?|$)/, "/tourgenie_admintest$2"));
  assert.equal(mongoose.connection.name, "tourgenie_admintest");
  await resetTestDatabase();

  const { default: AppSetting } = await import("../src/models/AppSetting.js");
  const { appSettings } = await import("../src/seed/data/reference.js");
  await AppSetting.create(appSettings);

  const { default: app } = await import("../src/app.js");
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  owner = await register("Owner", "owner@example.com");
  traveller = await register("Traveller", "traveller@example.com");
  newcomer = await register("Newcomer", "newcomer@example.com");

  // Roles and account age are set on the raw collection: neither can be
  // changed through the public API, which is the point.
  const { default: User } = await import("../src/models/User.js");
  const monthAgo = new Date(Date.now() - 30 * 86400000);
  await User.collection.updateOne({ email: "owner@example.com" }, { $set: { role: "owner", created_at: monthAgo } });
  await User.collection.updateOne({ email: "traveller@example.com" }, { $set: { created_at: monthAgo } });
});

after(async () => {
  // Index builds run in the background; dropping before they finish lets them
  // recreate the database afterwards.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  server?.close();
});

test("the console is for staff only", async () => {
  assert.equal((await call("GET", "/admin/users")).status, 401);
  assert.equal((await call("GET", "/admin/users", null, traveller.token)).status, 403);

  const { status, body } = await call("GET", "/admin/users", null, owner.token);
  assert.equal(status, 200);
  assert.equal(body.total, 3);
});

test("changing a role needs the password again, and is written to the audit log", async () => {
  const path = `/admin/users/${traveller.user.id}/role`;
  const change = { role: "moderator", reason: "Helping with the queue" };

  const unconfirmed = await call("PATCH", path, change, owner.token);
  assert.equal(unconfirmed.status, 403);
  assert.equal(unconfirmed.body.code, "reauth_required");

  const wrong = await call("POST", "/admin/reauth", { password: "not-it" }, owner.token);
  assert.equal(wrong.status, 403);

  const { body: confirmed } = await call("POST", "/admin/reauth", { password: "secret12" }, owner.token);
  assert.ok(confirmed.reauth_token);

  const done = await call("PATCH", path, change, owner.token, { "x-reauth-token": confirmed.reauth_token });
  assert.equal(done.status, 200);
  assert.equal(done.body.user.role, "moderator");

  const log = await call("GET", "/admin/audit-logs", null, owner.token);
  assert.ok(JSON.stringify(log.body).includes("Helping with the queue"));
});

test("a held post waits in the queue until a moderator approves it", async () => {
  const content = "First post from a brand new account.";
  const posted = await call("POST", "/community-posts", { place: "Cox's Bazar", content }, newcomer.token);
  assert.equal(posted.body.held, true);

  const queue = await call("GET", "/admin/moderation/queue", null, traveller.token); // now a moderator
  assert.equal(queue.status, 200);
  assert.ok(JSON.stringify(queue.body).includes(content));

  const feedBefore = await call("GET", "/community-posts");
  assert.ok(!feedBefore.body.posts.some((p) => p.content === content));

  const approved = await call("PATCH", `/admin/community-posts/${posted.body.post._id}/moderate`, { action: "approve" }, traveller.token);
  assert.equal(approved.status, 200);

  const feedAfter = await call("GET", "/community-posts");
  assert.ok(feedAfter.body.posts.some((p) => p.content === content));
});

test("a traveller's report reaches the staff list", async () => {
  const feed = await call("GET", "/community-posts");
  const post = feed.body.posts.find((p) => p.content.startsWith("First post"));

  const reported = await call("POST", "/reports", { target_type: "CommunityPost", target_id: post._id, reason: "spam" }, owner.token);
  assert.equal(reported.status, 201);

  const reports = await call("GET", "/admin/reports", null, owner.token);
  assert.equal(reports.status, 200);
  assert.ok(JSON.stringify(reports.body).includes(String(post._id)));
});

test("turning on moderation for everyone holds the next post", async () => {
  const set = await call("PATCH", "/admin/settings/community.require_moderation", { value: true }, owner.token);
  assert.equal(set.status, 200);

  const posted = await call("POST", "/community-posts", { place: "Sylhet", content: "Tea gardens in the rain." }, owner.token);
  assert.equal(posted.body.held, true);

  assert.equal((await call("PATCH", "/admin/settings/community.require_moderation", { value: false }, traveller.token)).status, 403);
});

test("bookings start empty, and an incomplete transport entry is refused", async () => {
  const bookings = await call("GET", "/admin/bookings", null, owner.token);
  assert.equal(bookings.status, 200);
  assert.equal(bookings.body.total, 0);

  // The transport catalogue exists now, so a row missing its route, times
  // and fare is a validation error rather than an unknown collection.
  assert.equal((await call("POST", "/admin/catalogue/transport", { operator: "Test" }, owner.token)).status, 400);
});
