// Budget and expense tracking, asked over HTTP.
//
// Runs the real app against its own database (…/tourgenie_expensetest),
// created and dropped per run, so it never touches real data.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import "dotenv/config";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET ||= "test-secret-for-the-expense-suite";

let server;
let base;
let owner;
let stranger;
let tripId;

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
  await mongoose.connect(uri.replace(/\/([^/?]+)(\?|$)/, "/tourgenie_expensetest$2"));
  assert.equal(mongoose.connection.name, "tourgenie_expensetest");

  const { default: ExpenseCategory } = await import("../src/models/ExpenseCategory.js");
  await ExpenseCategory.create([
    { code: "food", label: "Food", color: "#D9A441", sort_order: 2 },
    { code: "transport", label: "Transport", color: "#1C8C82", sort_order: 1 },
  ]);

  const { default: app } = await import("../src/app.js");
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  owner = (await call("POST", "/auth/register", { name: "Owner", email: "owner@example.com", password: "secret1" })).body;
  stranger = (await call("POST", "/auth/register", { name: "Other", email: "other@example.com", password: "secret1" })).body;

  const { default: Trip } = await import("../src/models/Trip.js");
  const trip = await Trip.create({
    user_id: owner.user.id,
    origin: "Dhaka",
    destination: "Cox's Bazar",
    start_date: new Date("2027-01-10"),
    end_date: new Date("2027-01-12"),
    travelers: 2,
    budget: 1000,
    budget_breakdown: [{ category: "food", label: "Food", amount: 400, color: "#D9A441" }],
    estimated_total: 400,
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

test("expense categories are listed in order with their colours", async () => {
  const { status, body } = await call("GET", "/reference/expense-categories");
  assert.equal(status, 200);
  assert.deepEqual(body.categories.map((c) => c.code), ["transport", "food"]);
  assert.equal(body.categories[1].color, "#D9A441");
});

test("an empty trip reports its whole budget remaining and the planned split", async () => {
  const { status, body } = await call("GET", `/trips/${tripId}/budget`, null, owner.token);
  assert.equal(status, 200);
  assert.equal(body.spent, 0);
  assert.equal(body.remaining, 1000);
  assert.equal(body.planned_total, 400);
  assert.equal(body.colors.Food, "#D9A441");
});

test("logging, editing and deleting an expense keeps the budget in step", async () => {
  const added = await call("POST", `/trips/${tripId}/expenses`, {
    category: "Food", description: "Dinner", amount: 600, trip_id: "ignored", is_estimated: true,
  }, owner.token);
  assert.equal(added.status, 201);
  assert.equal(added.body.expense.category, "Food");
  assert.equal(added.body.expense.category_code, "food");
  assert.equal(added.body.expense.is_estimated, false, "server-owned fields can't be set");
  const id = added.body.expense._id;

  await call("POST", `/trips/${tripId}/expenses`, { category: "transport", description: "Bus", amount: 500 }, owner.token);

  let summary = (await call("GET", `/trips/${tripId}/budget`, null, owner.token)).body;
  assert.equal(summary.spent, 1100);
  assert.equal(summary.over_budget, true);
  assert.equal(summary.overspend, 100);
  assert.deepEqual(summary.byCategory, { Food: 600, Transport: 500 });

  const edited = await call("PATCH", `/trips/${tripId}/expenses/${id}`, { amount: 300 }, owner.token);
  assert.equal(edited.status, 200);
  assert.equal(edited.body.expense.amount, 300);

  const list = await call("GET", `/trips/${tripId}/expenses`, null, owner.token);
  assert.equal(list.body.expenses.length, 2);

  assert.equal((await call("DELETE", `/trips/${tripId}/expenses/${id}`, null, owner.token)).status, 200);
  summary = (await call("GET", `/trips/${tripId}/budget`, null, owner.token)).body;
  assert.equal(summary.spent, 500);
  assert.equal(summary.over_budget, false);
});

test("a foreign-currency expense is stored in BDT as well", async () => {
  const added = await call("POST", `/trips/${tripId}/expenses`, {
    category: "food", description: "Pad thai", amount: 10, currency: "usd",
  }, owner.token);
  assert.equal(added.status, 201);
  assert.equal(added.body.expense.currency, "USD");
  assert.equal(added.body.expense.original_amount, 10);
  assert.ok(added.body.expense.amount > 10, "converted to taka");

  const unknown = await call("POST", `/trips/${tripId}/expenses`, {
    category: "food", description: "Snack", amount: 10, currency: "XYZ",
  }, owner.token);
  assert.equal(unknown.status, 400);
});

test("bad input is refused with a reason", async () => {
  const cases = [
    { description: "No category", amount: 5 },
    { category: "souvenirs", description: "Unknown category", amount: 5 },
    { category: "food", amount: 5 },
    { category: "food", description: "Negative", amount: -1 },
    { category: "food", description: "Bad date", amount: 5, date: "not-a-date" },
  ];
  for (const body of cases) {
    const res = await call("POST", `/trips/${tripId}/expenses`, body, owner.token);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.ok(res.body.message);
  }
});

test("someone else's trip looks like it doesn't exist", async () => {
  assert.equal((await call("GET", `/trips/${tripId}/budget`, null, stranger.token)).status, 404);
  assert.equal((await call("GET", `/trips/${tripId}/expenses`, null, stranger.token)).status, 404);
  const add = await call("POST", `/trips/${tripId}/expenses`, { category: "food", description: "x", amount: 1 }, stranger.token);
  assert.equal(add.status, 404);
  assert.equal((await call("GET", `/trips/${tripId}/budget`)).status, 401);
});

test("deleting the trip removes its expenses", async () => {
  assert.equal((await call("DELETE", `/trips/${tripId}`, null, owner.token)).status, 200);
  const { default: Expense } = await import("../src/models/Expense.js");
  assert.equal(await Expense.countDocuments({ trip_id: tripId }), 0);
});
