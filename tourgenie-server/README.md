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
| `npm run seed` | Loads the reference data (countries, destinations, interest tags, cost benchmarks, expense categories, exchange rates, chat intents, climate and forecasts, hotels, packing templates, nearby services), then the demo account and trip, and the demo travellers' community posts and reviews |
| `npm run seed:catalog` | Loads only the reference data |
| `npm run seed:demo` | Loads only the demo account and trip |
| `npm run seed:weather` | Regenerates the climate normals and the 180-day forecast window, and drops forecast days that have passed. Run it now and then so the window keeps reaching ahead |
| `npm run images:upload` | Uploads place photographs to Cloudinary and records their URLs in `seed/data/placeImages.js`. Needs the `CLOUDINARY_*` variables; without photographs, cards show a gradient |
| `npm run make-owner -- someone@example.com` | Gives an existing account the owner role, which can manage staff |
| `npm run set-password -- someone@example.com "NewPassw0rd"` | Sets an account's password from the command line |
| `npm run db:orphans` | Reports records whose user or trip no longer exists. Add `-- --fix` to delete them |
| `npm run seed:validate` | Checks the seed data files for broken references, with no database needed |
| `npm run db:verify` | Runs one query per feature against the database and reports pass or fail |

Every seed write is an upsert on a stable key (country code, destination slug,
tag code, email, destination and date), so the seed can be run again without
creating duplicates.

## Catalogue and reference endpoints

| Method and path | Returns |
|---|---|
| `GET /api/destinations` | Active destinations plus the countries with their destination counts. Filters: `country_code`, `type`, `q`, `limit` |
| `GET /api/destinations/compare?slugs=a,b&origin=Dhaka` | Up to four destinations side by side: climate, cost per day by tier, attractions, hotels, and the journey from `origin` |
| `GET /api/destinations/:idOrSlug` | One destination |
| `GET /api/destinations/:idOrSlug/climate` | The twelve monthly climate normals and a best-time-to-visit summary |
| `GET /api/reference/countries` | Active countries for the register form's picker |
| `GET /api/reference/currencies` | Currencies and their BDT rates |
| `GET /api/reference/expense-categories` | Expense categories with the colour the Budget page uses |
| `GET /api/reference/interest-tags` | Interest chips for trip planning |

`POST /api/auth/register` also accepts an optional `country_code`. It must
match an active country. Without one, the account defaults to Bangladesh.

## Hotels

| Method and path | Returns |
|---|---|
| `GET /api/hotels` | Hotels for a `city` or `destination_id`. Optional `sort` (`price` or `rating`) and `maxPrice`. With `check_in`, `check_out` and `guests` and a `STAYAPI_KEY`, live rates are fetched and cached for six hours; otherwise the seeded catalogue is used |
| `POST /api/hotels/:id/select` | Signed in. Sets the hotel for `trip_id`; on a multi-city trip, for the given `city` |

The chosen hotel is added to the itinerary as a check-in row and a check-out
row. The whole stay is charged once, on the check-out row.

## Community, reviews and nearby services

| Method and path | Returns |
|---|---|
| `GET /api/community` | The feed, newest first, optionally for one `place`. Readable signed out; signed in, it also marks your likes and shows your own posts awaiting moderation |
| `GET /api/community/places` | The places a post can be filed under, grouped by country |
| `POST /api/community` | Signed in. Posts `place` and `content` |
| `POST /api/community/:id/like` | Signed in. Likes the post, or takes the like back |
| `GET /api/reviews/attraction/:attractionId` | Approved reviews of one attraction |
| `POST /api/reviews` | Signed in. Reviews an attraction: `attraction_id`, `rating` (1–5), `comment` |
| `GET /api/nearby?city=` | Restaurants, ATMs, pharmacies and other services in a city, or near `lat` and `lng` within `radius_km`. Optional `category` |

A new post or review is held for moderation instead of going live if it
contains a link or a watched word, or if it is the first post from an account
less than a day old. Its author still sees it, marked as held.

## Travel documents and packing (signed in)

| Method and path | Returns |
|---|---|
| `GET /api/documents` | Your travel documents |
| `POST /api/documents` | Adds one: `type`, `title`, `file_url`, optional `expiry_date` |
| `DELETE /api/documents/:id` | Removes one of yours |
| `GET /api/trips/:tripId/packing-list` | The trip's packing list, or `null` before one is generated |
| `POST /api/trips/:tripId/packing-list/generate` | Builds the list from the trip's length, party size and forecast |
| `PATCH /api/trips/:tripId/packing-list/items` | Ticks or unticks one item: `category`, `name`, `checked` |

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
| `POST /api/trips/:tripId/weather-swap` | Previews moving the weather-dependent activities off the wet days. Add `?apply=true` (or `{ "apply": true }`) to write the changes |
| `GET /api/chat/quick-actions` | The suggestion chips shown above the chat input |
| `GET /api/chat/session?trip_id=` | The saved conversation for a trip, or with no `trip_id` the general one |
| `POST /api/chat/messages` | Sends `message` (and optional `trip_id`, `session_id`) and returns the reply |

The assistant answers questions from the database, so it needs no AI key. It
estimates the cost of a trip to any destination named in a message, and answers
budget and weather questions from the open trip.

It can also change the open trip's itinerary:

- **"What if it rains?"** previews the rainy-day swap, and **"swap the rainy
  days now"** applies it. Each outdoor activity on a wet day is replaced with an
  indoor attraction that isn't on the plan yet, or traded with an indoor one
  already booked on a dry day. This also needs no AI key.
- **"Make it cheaper"**, **"add a day"**, **"vegetarian only"** and the other
  edit requests send the message and the current plan to the AI planner and
  save the result. Adding or removing a day moves the trip's end date too.
  These need `GROQ_API_KEY`, `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`; without
  one, or if the planner fails, the plan is left unchanged and the reply says so.

Only the trip's owner can ask for an AI edit, since it replaces the whole plan.

## Admin console (staff only)

Everything under `/api/admin` needs a signed-in moderator, admin or owner.
Moderators can read and moderate; admins can also change the catalogue and
accounts; only the owner can change roles and settings. The seed creates one
owner, `admin@tourgenie.ai` with the password `Admin123!`. Change it after the
first sign-in.

| Area | Endpoints |
|---|---|
| Overview | `GET /analytics`, `/analytics/trends`, `/attention`, `/health`, `/search?q=` |
| Accounts | `GET /users`, `/users/:id`, `/users/:id/footprint`; `PATCH /users/:id/status`, `/users/:id/role`; `DELETE /users/:id`; `POST /users/:id/restore`, `/users/:id/anonymise` |
| Trips | `GET /trips`, `/trips/:id` |
| Catalogue | `GET`, `POST`, `PATCH`, `DELETE` on `/catalogue/:resource` (destinations, hotels, attractions, packing templates and more), with restore and bulk actions |
| Moderation | `GET /moderation/queue`, `/moderation/stats`, `/reports`; `PATCH /reports/:id`, `/community-posts/:id/moderate`, `/reviews/:id/moderate` |
| Notes, audit, exports | `GET`, `POST`, `PATCH`, `DELETE` on `/notes`; `GET /audit-logs`, `/exports`, `/exports/:report` |
| Settings | `GET /settings`; `PATCH /settings/:key` |

Changing a role, anonymising an account, or a permanent delete needs the
password again: `POST /api/admin/reauth` with `{ "password" }` returns a
token valid for two minutes, sent back in the `x-reauth-token` header. Every
change is written to the audit log.

Travellers report a post or review with `POST /api/reports` (`target_type`,
`target_id`, `reason`); `GET /api/reports/mine` lists their own reports.

Bookings, notifications and trip sharing arrive in later weeks. Until their
models exist, the admin pages for them list nothing and refuse changes (see
`src/utils/laterModel.js`).
