// Community posts, reviews, travel documents, packing lists and nearby
// services, asked over HTTP.
//
// Runs the real app against its own database (…/tourgenie_communitytest),
// created and dropped per run, so it never touches real data.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { resetTestDatabase } from "./helpers/testDatabase.js";
import { signUp } from "./helpers/accounts.js";
import "dotenv/config";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET ||= "test-secret-for-the-community-suite";

let server;
let base;
let veteran; // an account old enough that its posts aren't held
let newcomer; // registered moments ago
let tripId;
let attractionId;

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
  await mongoose.connect(uri.replace(/\/([^/?]+)(\?|$)/, "/tourgenie_communitytest$2"));
  assert.equal(mongoose.connection.name, "tourgenie_communitytest");
  await resetTestDatabase();

  const { default: Destination } = await import("../src/models/Destination.js");
  const { default: Attraction } = await import("../src/models/Attraction.js");
  const { default: PackingTemplate } = await import("../src/models/PackingTemplate.js");
  const { default: NearbyService } = await import("../src/models/NearbyService.js");
  const { destinations, attractions } = await import("../src/seed/data/catalog.js");
  const { packingTemplates } = await import("../src/seed/data/packingTemplates.js");
  const { namedServices } = await import("../src/seed/data/nearbyServices.js");

  const cox = await Destination.create(destinations.find((d) => d.slug === "coxs-bazar"));
  const { destination_slug, ...laboni } = attractions.find((a) => a.slug === "laboni-beach");
  attractionId = String((await Attraction.create({ ...laboni, destination_id: cox._id }))._id);
  await PackingTemplate.create(packingTemplates);
  await NearbyService.create(
    namedServices
      .filter((n) => n.destination_slug === "coxs-bazar")
      .map(({ destination_slug: _slug, ...n }) => ({ ...n, destination_id: cox._id }))
  );

  const { default: app } = await import("../src/app.js");
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  veteran = await signUp(call, { name: "Veteran", email: "veteran@example.com", password: "secret1" });
  newcomer = await signUp(call, { name: "Newcomer", email: "newcomer@example.com", password: "secret1" });
  const { default: User } = await import("../src/models/User.js");
  // created_at is immutable through the model, so the raw collection is used.
  await User.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(veteran.user.id) },
    { $set: { created_at: new Date(Date.now() - 30 * 86400000) } }
  );

  const { default: Trip } = await import("../src/models/Trip.js");
  const trip = await Trip.create({
    user_id: veteran.user.id,
    origin: "Dhaka",
    destination: "Cox's Bazar",
    destination_id: cox._id,
    start_date: new Date(Date.UTC(2027, 0, 10)),
    end_date: new Date(Date.UTC(2027, 0, 13)),
    travelers: 2,
    budget: 30000,
  });
  tripId = String(trip._id);
});

after(async () => {
  // Index builds run in the background; dropping before they finish lets them
  // recreate the database afterwards.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  server?.close();
});

test("an established account's post goes straight to the feed, and anyone can read it", async () => {
  const made = await call("POST", "/community-posts", { place: "Cox's Bazar", content: "Sunrise at Inani is worth the early start." }, veteran.token);
  assert.equal(made.status, 201);
  assert.equal(made.body.held, false);

  const feed = await call("GET", "/community-posts");
  assert.equal(feed.status, 200);
  assert.ok(feed.body.posts.some((p) => p.content.startsWith("Sunrise at Inani")));
  assert.ok(feed.body.posts.every((p) => p.liked_by === undefined), "who liked a post stays private");
});

test("a brand-new account's first post, and any post with a link, waits for moderation", async () => {
  const first = await call("POST", "/community-posts", { place: "Cox's Bazar", content: "Hello from a new traveller." }, newcomer.token);
  assert.equal(first.body.held, true);

  const linked = await call("POST", "/community-posts", { place: "Cox's Bazar", content: "Cheap rooms at cheaptrips.xyz" }, veteran.token);
  assert.equal(linked.body.held, true);
  assert.match(linked.body.held_because, /link/i);

  const asGuest = await call("GET", "/community-posts");
  assert.ok(!asGuest.body.posts.some((p) => p.content === "Hello from a new traveller."));
  const asAuthor = await call("GET", "/community-posts", null, newcomer.token);
  const mine = asAuthor.body.posts.find((p) => p.content === "Hello from a new traveller.");
  assert.equal(mine?.held_for_review, true);
});

test("liking a post toggles, and needs an account", async () => {
  const feed = await call("GET", "/community-posts");
  const post = feed.body.posts.find((p) => p.content.startsWith("Sunrise at Inani"));
  assert.equal((await call("POST", `/community-posts/${post._id}/like`)).status, 401);

  const liked = await call("POST", `/community-posts/${post._id}/like`, {}, newcomer.token);
  assert.deepEqual(liked.body, { liked: true, likes: 1 });
  const unliked = await call("POST", `/community-posts/${post._id}/like`, {}, newcomer.token);
  assert.deepEqual(unliked.body, { liked: false, likes: 0 });
});

test("a review is listed under its attraction", async () => {
  const made = await call("POST", "/reviews", { attraction_id: attractionId, rating: 5, comment: "Busy but lovely at sunset." }, veteran.token);
  assert.equal(made.status, 201);
  const { body } = await call("GET", `/reviews/attraction/${attractionId}`);
  assert.equal(body.reviews.length, 1);
  assert.equal(body.reviews[0].rating, 5);

  assert.equal((await call("POST", "/reviews", { attraction_id: attractionId }, veteran.token)).status, 400);
});

test("travel documents are private to their owner", async () => {
  const added = await call("POST", "/documents", { type: "passport", title: "Passport", file_url: "https://example.com/p.pdf" }, veteran.token);
  assert.equal(added.status, 201);
  const id = added.body.document._id;

  assert.equal((await call("GET", "/documents", null, veteran.token)).body.documents.length, 1);
  assert.equal((await call("GET", "/documents", null, newcomer.token)).body.documents.length, 0);
  assert.equal((await call("DELETE", `/documents/${id}`, null, newcomer.token)).status, 404);
  assert.equal((await call("DELETE", `/documents/${id}`, null, veteran.token)).status, 200);
  assert.equal((await call("GET", "/documents")).status, 401);
});

test("a packing list is generated for the trip and items can be ticked", async () => {
  assert.equal((await call("POST", `/trips/${tripId}/packing-list/generate`, {}, newcomer.token)).status, 404);

  const made = await call("POST", `/trips/${tripId}/packing-list/generate`, {}, veteran.token);
  assert.equal(made.status, 201);
  const categories = made.body.packing_list.categories;
  assert.ok(categories.length > 0);
  const category = categories[0];
  const item = category.items[0];

  const ticked = await call(
    "PATCH",
    `/trips/${tripId}/packing-list/items`,
    { category: category.name ?? category.category, name: item.name, checked: true },
    veteran.token
  );
  assert.equal(ticked.status, 200);

  const saved = await call("GET", `/trips/${tripId}/packing-list`, null, veteran.token);
  const savedItem = saved.body.packing_list.categories
    .flatMap((c) => c.items)
    .find((i) => i.name === item.name);
  assert.equal(savedItem.checked, true);
});

test("nearby services are found by city, and a bad category is refused", async () => {
  const { status, body } = await call("GET", `/nearby?city=${encodeURIComponent("Cox's Bazar")}`);
  assert.equal(status, 200);
  assert.ok(body.services.length > 0);
  assert.equal((await call("GET", "/nearby?city=Dhaka&category=spaceport")).status, 400);
  assert.equal((await call("GET", "/nearby")).status, 400);
});
