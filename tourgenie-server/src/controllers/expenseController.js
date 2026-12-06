import mongoose from "mongoose";
import Expense from "../models/Expense.js";
import ExpenseCategory from "../models/ExpenseCategory.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { findTripForUser, EDIT, VIEW } from "../services/tripAccess.js";
import { currencyMeta, toBdt } from "../utils/currency.js";

// FR-09 Budget Management and FR-10 Expense Tracker.
//
// Amounts are summed in BDT, the storage currency. A hand-logged expense may
// be entered in another currency; it is converted when it is saved and the
// original amount is kept alongside.

const PAYMENT_METHODS = ["cash", "card", "mobile_banking", "bank_transfer", "other"];

// The fields a traveller may set. Anything else in the body (trip_id,
// amount_bdt, is_estimated…) is the server's to decide.
const EDITABLE = ["category", "description", "amount", "currency", "date", "payment_method", "split_between", "notes"];

function pick(body = {}) {
  const out = {};
  for (const key of EDITABLE) if (body[key] !== undefined) out[key] = body[key];
  return out;
}

// code → { label, color } for every active category.
async function categoryTable() {
  const rows = await ExpenseCategory.find({ is_active: true }).sort({ sort_order: 1 }).lean();
  return new Map(rows.map((row) => [row.code, row]));
}

function labelFor(code, table) {
  if (!code) return "Miscellaneous";
  const row = table.get(String(code).toLowerCase());
  if (row) return row.label;
  const c = String(code);
  return c.charAt(0).toUpperCase() + c.slice(1);
}

// Checks shared by create and update. Returns an error message, or null.
async function validate(fields, { partial = false } = {}) {
  if (!partial || fields.category !== undefined) {
    const code = String(fields.category || "").trim().toLowerCase();
    if (!code) return "Choose a category";
    if (!(await ExpenseCategory.exists({ code, is_active: true }))) return `Unknown category: ${code}`;
    fields.category = code;
  }
  if (!partial || fields.description !== undefined) {
    fields.description = String(fields.description || "").trim();
    if (!fields.description) return "Add a short description";
  }
  if (!partial || fields.amount !== undefined) {
    const amount = Number(fields.amount);
    if (!Number.isFinite(amount) || amount < 0) return "Amount must be a positive number";
    fields.amount = amount;
  }
  if (fields.date !== undefined) {
    const date = new Date(fields.date);
    if (Number.isNaN(date.getTime())) return "That date isn't valid";
    fields.date = date;
  }
  if (fields.payment_method !== undefined && !PAYMENT_METHODS.includes(fields.payment_method)) {
    return "Unknown payment method";
  }
  if (fields.split_between !== undefined) {
    const split = Number(fields.split_between);
    if (!Number.isInteger(split) || split < 1) return "Split must be at least 1";
    fields.split_between = split;
  }
  return null;
}

// Converts to BDT and records both figures. Returns an error message, or null.
async function applyCurrency(fields, existing = null) {
  const currency = String(fields.currency || existing?.currency || "BDT").toUpperCase();
  const amount = fields.amount ?? existing?.amount;
  const { amount: bdt, converted } = await toBdt(amount, currency);
  if (!converted && currency !== "BDT") return `Unsupported currency: ${currency}`;
  fields.currency = currency;
  fields.amount_bdt = Math.round(bdt);
  return null;
}

function toRow(expense, table) {
  const plain = typeof expense.toObject === "function" ? expense.toObject() : expense;
  return {
    ...plain,
    category_code: plain.category,
    category: labelFor(plain.category, table),
    original_amount: plain.amount,
    amount: plain.amount_bdt ?? plain.amount,
  };
}

// Exported so other features (the trip PDF, the chat assistant) can report
// exactly what the Budget page shows instead of summing expenses again.
export async function buildBudgetSummary(trip) {
  const [expenses, table, money] = await Promise.all([
    Expense.find({ trip_id: trip._id }).lean(),
    categoryTable(),
    currencyMeta(trip.currency || "BDT"),
  ]);

  const byCategory = {};
  let spent = 0;
  for (const expense of expenses) {
    const amount = expense.amount_bdt ?? expense.amount;
    const label = labelFor(expense.category, table);
    byCategory[label] = (byCategory[label] || 0) + amount;
    spent += amount;
  }

  return {
    budget: trip.budget,
    spent,
    remaining: trip.budget - spent,
    byCategory,
    // The colour for each label, so the donut matches the planned split.
    colors: Object.fromEntries([...table.values()].map((row) => [row.label, row.color])),

    currency: money.currency,
    symbol: "৳",
    over_budget: spent > trip.budget,
    overspend: Math.max(0, spent - trip.budget),
    logged_total: spent,
    expense_count: expenses.length,
    // The split computed when the trip was created, shown before a single
    // expense has been logged.
    planned_breakdown: trip.budget_breakdown || [],
    planned_total: trip.estimated_total || 0,
    budget_tier: trip.budget_tier,
  };
}

export const getBudgetSummary = asyncHandler(async (req, res) => {
  const trip = await findTripForUser(req.params.tripId, req.user._id, { level: VIEW });
  if (!trip) return res.status(404).json({ message: "Trip not found" });
  res.json(await buildBudgetSummary(trip));
});

export const getExpenses = asyncHandler(async (req, res) => {
  const trip = await findTripForUser(req.params.tripId, req.user._id, { level: VIEW });
  if (!trip) return res.status(404).json({ message: "Trip not found" });

  const [expenses, table] = await Promise.all([
    Expense.find({ trip_id: trip._id }).sort({ date: -1, created_at: -1 }).lean(),
    categoryTable(),
  ]);
  res.json({ expenses: expenses.map((e) => toRow(e, table)) });
});

export const addExpense = asyncHandler(async (req, res) => {
  const trip = await findTripForUser(req.params.tripId, req.user._id, { level: EDIT });
  if (!trip) return res.status(404).json({ message: "Trip not found" });

  const fields = pick(req.body);
  const problem = (await validate(fields)) || (await applyCurrency(fields));
  if (problem) return res.status(400).json({ message: problem });

  const expense = await Expense.create({ ...fields, trip_id: trip._id, user_id: req.user._id });
  res.status(201).json({ expense: toRow(expense, await categoryTable()) });
});

export const updateExpense = asyncHandler(async (req, res) => {
  const trip = await findTripForUser(req.params.tripId, req.user._id, { level: EDIT });
  if (!trip) return res.status(404).json({ message: "Trip not found" });
  if (!mongoose.isValidObjectId(req.params.expenseId)) {
    return res.status(404).json({ message: "Expense not found" });
  }

  const existing = await Expense.findOne({ _id: req.params.expenseId, trip_id: trip._id });
  if (!existing) return res.status(404).json({ message: "Expense not found" });

  const fields = pick(req.body);
  let problem = await validate(fields, { partial: true });
  if (!problem && (fields.amount !== undefined || fields.currency !== undefined)) {
    problem = await applyCurrency(fields, existing);
  }
  if (problem) return res.status(400).json({ message: problem });

  existing.set(fields);
  await existing.save();
  res.json({ expense: toRow(existing, await categoryTable()) });
});

export const deleteExpense = asyncHandler(async (req, res) => {
  const trip = await findTripForUser(req.params.tripId, req.user._id, { level: EDIT });
  if (!trip) return res.status(404).json({ message: "Trip not found" });
  if (!mongoose.isValidObjectId(req.params.expenseId)) {
    return res.status(404).json({ message: "Expense not found" });
  }

  const expense = await Expense.findOneAndDelete({ _id: req.params.expenseId, trip_id: trip._id });
  if (!expense) return res.status(404).json({ message: "Expense not found" });
  res.json({ message: "Expense deleted" });
});
