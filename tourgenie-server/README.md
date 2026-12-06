# TourGenie API

This Express and MongoDB API supports the login, registration, dashboard,
trip planning, destination, budget, weather and chat pages.

From the repository root, copy `.env.example` to `.env` in this directory and
set `MONGODB_URI` and `JWT_SECRET`. Install dependencies with `npm run
install:all`, then run `npm run seed --prefix tourgenie-server` to load the
catalogue and a demo account and trip. Start the API with `npm run dev:server`.

Demo login: `moontashir@tourgenie.ai` / `Traveler123!`.

## Seed and database scripts

Run these from this directory.

| Script | What it does |
|---|---|
| `npm run seed` | Loads the reference data (countries, destinations, interest tags, cost benchmarks, expense categories, exchange rates, chat intents, climate and forecasts), then the demo account and trip |
| `npm run seed:catalog` | Loads only the reference data |
| `npm run seed:demo` | Loads only the demo account and trip |
| `npm run seed:weather` | Regenerates the climate normals and the 180-day forecast window, and drops forecast days that have passed. Run it now and then so the window keeps reaching ahead |
| `npm run seed:validate` | Checks the seed data files for broken references, with no database needed |
| `npm run db:verify` | Runs one query per feature against the database and reports pass or fail |

Every seed write is an upsert on a stable key (country code, destination slug,
tag code, email, destination and date), so the seed can be run again without
creating duplicates.

## Catalogue and reference endpoints

| Method and path | Returns |
|---|---|
| `GET /api/destinations` | Active destinations plus the countries with their destination counts. Filters: `country_code`, `type`, `q`, `limit` |
| `GET /api/destinations/:idOrSlug` | One destination |
| `GET /api/destinations/:idOrSlug/climate` | The twelve monthly climate normals and a best-time-to-visit summary |
| `GET /api/reference/countries` | Active countries for the register form's picker |
| `GET /api/reference/currencies` | Currencies and their BDT rates |
| `GET /api/reference/expense-categories` | Expense categories with the colour the Budget page uses |
| `GET /api/reference/interest-tags` | Interest chips for trip planning |

`POST /api/auth/register` also accepts an optional `country_code`. It must
match an active country. Without one, the account defaults to Bangladesh.

## Budget and expenses (signed in)

| Method and path | Does |
|---|---|
| `GET /api/trips/:tripId/budget` | Budget, spent, remaining, spending per category, and the planned split |
| `GET /api/trips/:tripId/expenses` | The expense log, newest first |
| `POST /api/trips/:tripId/expenses` | Logs an expense: `category` (a category code), `description`, `amount`, optional `currency`, `date`, `payment_method`, `split_between`, `notes` |
| `PATCH /api/trips/:tripId/expenses/:expenseId` | Changes any of those fields |
| `DELETE /api/trips/:tripId/expenses/:expenseId` | Removes an expense |

Amounts in another currency are converted to BDT when saved; the original
amount and currency are kept too.

## Weather and chat (signed in)

| Method and path | Does |
|---|---|
| `GET /api/trips/:tripId/weather` | One forecast per trip day, plus the wet days. Days past the forecast window show the month's typical weather |
| `GET /api/chat/quick-actions` | The suggestion chips shown above the chat input |
| `GET /api/chat/session?trip_id=` | The saved conversation for a trip, or with no `trip_id` the general one |
| `POST /api/chat/messages` | Sends `message` (and optional `trip_id`, `session_id`) and returns the reply |

The assistant answers from the database, so it needs no AI key. It estimates
the cost of a trip to any destination named in a message, and answers budget
and weather questions from the open trip. It recognises requests to edit the
day-by-day plan but does not make those edits yet.
