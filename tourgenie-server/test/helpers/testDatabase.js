// Shared setup for the suites that run against a throwaway database.
//
// Two things every such suite needs before its first test:
//
// 1. An empty database. Each suite drops its database when it finishes, but a
//    run that is interrupted (Ctrl-C, a crash, a CI timeout) never gets that
//    far, and the next run would then find last time's accounts and fail on
//    "email already registered". Dropping at the start as well makes every
//    run independent of the one before it.
//
// 2. The core countries. Sign-up looks the traveller's country up in the
//    `countries` collection (Bangladesh by default) and refuses the request
//    when it is missing, so a suite that registers accounts over HTTP needs
//    at least Bangladesh. Suites that seed their own countries pass
//    `{ countries: false }`.
//
// Call it only after asserting the connection is the suite's own test
// database: it drops everything in whatever database it is connected to.
import mongoose from "mongoose";
import Country from "../../src/models/Country.js";

export async function resetTestDatabase({ countries = true } = {}) {
  await mongoose.connection.dropDatabase();
  if (!countries) return;
  await Country.create([
    { name: "Bangladesh", code: "BD", currency: "BDT", pricing_currency: "BDT", is_core: true, is_active: true },
    { name: "Thailand", code: "TH", currency: "THB", pricing_currency: "BDT", is_core: true, is_active: true },
  ]);
}
