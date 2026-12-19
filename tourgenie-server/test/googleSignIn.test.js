// Sign in with Google (federated identity), asked over HTTP.
//
// Google is never contacted. The one call that would reach it,
// OAuth2Client.verifyIdToken, is replaced with a stub that maps a fake
// credential string to the profile Google would have vouched for. Everything
// after that runs for real: finding the account by Google subject, linking to
// an existing password account by verified email, creating a new account, and
// issuing a TourGenie session token.
//
// Runs against its own database (…/tourgenie_googletest), reset at the start
// and dropped at the end, so it can never touch real accounts.
import test, { before, after, mock } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import "dotenv/config";
import { OAuth2Client } from "google-auth-library";
import { resetTestDatabase } from "./helpers/testDatabase.js";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET ||= "test-secret-for-the-google-suite";
const CLIENT_ID = "test-client.apps.googleusercontent.com";

// credential string -> the profile Google would return for it
const PROFILES = {
  "new-user": { sub: "g-100", email: "Nadia@Gmail.com", email_verified: true, name: "Nadia", picture: "https://example.org/n.png" },
  "unverified": { sub: "g-200", email: "fake@gmail.com", email_verified: false, name: "Fake" },
  "existing-password-user": { sub: "g-300", email: "rina@example.com", email_verified: true, name: "Rina G" },
};

let server;
let base;

async function call(method, path, body, token) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

before(async () => {
  const uri = process.env.MONGODB_URI;
  assert.ok(uri, "MONGODB_URI must be set to run these tests");
  await mongoose.connect(uri.replace(/\/([^/?]+)(\?|$)/, "/tourgenie_googletest$2"));
  assert.equal(mongoose.connection.name, "tourgenie_googletest");
  await resetTestDatabase();

  mock.method(OAuth2Client.prototype, "verifyIdToken", async function ({ idToken, audience }) {
    // The real library refuses a token minted for another app; so does this.
    assert.equal(audience, CLIENT_ID, "the server must check the token's audience");
    const profile = PROFILES[idToken];
    if (!profile) throw new Error("Wrong number of segments in token");
    return { getPayload: () => profile };
  });

  const { default: app } = await import("../src/app.js");
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  server?.close();
});

test("with no client ID configured, the button is hidden and the endpoint is off", async () => {
  delete process.env.GOOGLE_CLIENT_ID;

  const providers = await call("GET", "/auth/providers");
  assert.equal(providers.status, 200);
  assert.equal(providers.body.google, null);

  const attempt = await call("POST", "/auth/google", { credential: "new-user" });
  assert.equal(attempt.status, 503);
});

test("with a client ID configured, the client is told which one to use", async () => {
  process.env.GOOGLE_CLIENT_ID = CLIENT_ID;

  const providers = await call("GET", "/auth/providers");
  assert.deepEqual(providers.body.google, { client_id: CLIENT_ID });
});

test("a missing or forged credential is refused", async () => {
  assert.equal((await call("POST", "/auth/google", {})).status, 400);

  const forged = await call("POST", "/auth/google", { credential: "not-a-real-token" });
  assert.equal(forged.status, 401);
  assert.match(forged.body.message, /Google sign-in failed/);
});

test("a first Google sign-in creates the account and signs it in", async () => {
  const first = await call("POST", "/auth/google", { credential: "new-user" });
  assert.equal(first.status, 201);
  assert.equal(first.body.created, true);
  assert.equal(first.body.user.email, "nadia@gmail.com", "email is stored lower-case");
  assert.equal(first.body.user.country_code, "BD", "Bangladesh is assumed when no country is sent");
  assert.deepEqual(first.body.user.linked_providers, ["google"]);

  const me = await call("GET", "/auth/me", null, first.body.token);
  assert.equal(me.status, 200);
  assert.equal(me.body.user.name, "Nadia");
});

test("signing in again with the same Google account reuses it", async () => {
  const again = await call("POST", "/auth/google", { credential: "new-user" });
  assert.equal(again.status, 200);
  assert.equal(again.body.created, false);

  const { default: User } = await import("../src/models/User.js");
  assert.equal(await User.countDocuments({ email: "nadia@gmail.com" }), 1, "no duplicate account");
});

test("an unverified Google email cannot create or claim an account", async () => {
  const res = await call("POST", "/auth/google", { credential: "unverified" });
  assert.equal(res.status, 401);
  assert.match(res.body.message, /isn't verified/);

  const { default: User } = await import("../src/models/User.js");
  assert.equal(await User.countDocuments({ email: "fake@gmail.com" }), 0);
});

test("Google links to an existing password account with the same verified email", async () => {
  const registered = await call("POST", "/auth/register", { name: "Rina", email: "rina@example.com", password: "secret12" });
  assert.equal(registered.status, 201);

  const viaGoogle = await call("POST", "/auth/google", { credential: "existing-password-user" });
  assert.equal(viaGoogle.status, 200);
  assert.equal(viaGoogle.body.created, false);
  assert.equal(viaGoogle.body.user.name, "Rina", "the existing account is kept, not renamed");
  assert.deepEqual(viaGoogle.body.user.linked_providers, ["google"]);

  // The password still works after linking.
  const withPassword = await call("POST", "/auth/login", { email: "rina@example.com", password: "secret12" });
  assert.equal(withPassword.status, 200);
  assert.equal(withPassword.body.user.id, viaGoogle.body.user.id);
});
