# TourGenie AI

An AI-assisted travel planner for Bangladesh and nearby destinations. Describe
where you want to go, how long for and what you want to spend, and TourGenie
builds a day-by-day itinerary with real attractions, transport between them,
hotel options, a weather outlook and a running budget — then keeps the whole
trip in one place while you take it.

Built as a MERN-stack project for CSE 327: Software Engineering (Section 07,
Fall 2026).

**Authors:** Quazi Md Sadman · Moontashir Azim

| | |
|---|---|
| **Frontend** | React 19 (Vite), Tailwind CSS, React Router, Leaflet |
| **Backend** | Node.js, Express 5, MongoDB (Mongoose) |
| **Auth** | JWT + bcrypt, with emailed one-time codes for password reset |
| **AI** | Groq / Claude / OpenAI, tried in order — all optional |
| **Payments** | SSLCommerz (sandbox or live), optional |

---

## What it does

| Feature | Where |
|---|---|
| Register, log in, reset a forgotten password by emailed code | `/login`, `/register`, `/forgot-password` |
| Plan a trip — destination, dates, party size, budget, interests | `/plan` |
| Live cost estimate while you fill the form, before the trip exists | `/plan` |
| AI itinerary, day by day, with a drag-and-drop schedule | `/itinerary` |
| Pick your own attractions and have the plan route around them | `/attractions` |
| Browse and compare destinations, with best-time-to-visit climate data | `/destinations` |
| Buses, trains, launches and flights between cities, booked and paid online | `/booking` |
| Map view with route variants, journey legs and per-day pins | `/map` |
| Hotels with rates for the trip's own stay, and room booking | `/hotels` |
| Budget tracker — planned vs. actual, per category | `/budget` |
| Weather outlook per day, with rainy-day swaps for outdoor plans | `/itinerary`, `/weather` |
| Travel documents and a packing list built from the destination and season | `/documents` |
| Chat assistant that answers questions and edits the plan | `/chat` |
| Community posts and attraction reviews, with reporting | `/community` |
| Share a trip with companions, confirm it and email the plan as a PDF | `/itinerary` |
| Printable trip sheet | `/itinerary/print` |
| Notifications for departures, weather, budget and bookings | the bell in the header |
| Account settings, dark mode and five interface languages | `/settings`, the header |
| Admin API — users, content, moderation, catalogue, analytics | `/api/admin` |

### Everything is database-backed

Weather forecasts, climate normals, routes, nearby places, hotels and rate
cards, transport, flight schedules, cost benchmarks, packing rules, chat
intents and UI translations all live in MongoDB. External providers stay
available as an *enrichment* path — an LLM drafting a plan, a live fare API
improving on a seeded schedule — never as a hard dependency. **The app runs
with no third-party API keys at all.**

---

## Repository layout

```
TourGenie/
├── tourgenie-ai/       React frontend (Vite)
├── tourgenie-server/   Express API, MongoDB models, seeds, services and tests
├── api/index.js        Vercel serverless entry for the API
└── vercel.json         One Vercel project for client and API
```

More detail: [frontend](tourgenie-ai/README.md) ·
[backend](tourgenie-server/README.md) ·
[database schema](tourgenie-server/docs/DATABASE.md)

---

## Quick start

You need Node.js 20.19+ (or 22.12+) and a MongoDB connection string (a free
Atlas M0 cluster is plenty).

1. Install both apps from the repository root:

   ```sh
   npm run install:all
   ```

2. Copy `tourgenie-server/.env.example` to `tourgenie-server/.env` and set
   `MONGODB_URI` and a private `JWT_SECRET`.

3. Load the catalogue and the demo accounts:

   ```sh
   npm run seed --prefix tourgenie-server
   ```

4. Start the API and the client in two terminals:

   ```sh
   npm run dev:server
   npm run dev:client
   ```

   The API answers at <http://localhost:5000/api/health>; open the Vite URL
   the client prints.

### Demo accounts

| Role | Email | Password |
|---|---|---|
| Owner (admin) | `admin@tourgenie.ai` | `Admin123!` |
| Traveller | `moontashir@tourgenie.ai` | `Traveler123!` |

Seed credentials for a coursework database — change them before anything is
exposed publicly.

---

## Configuration

Everything except the database and the JWT secret is optional. Without a key,
the matching feature falls back to seeded data and the UI says so.

| Variable | What it unlocks |
|---|---|
| `MONGODB_URI`, `JWT_SECRET` | **Required.** Database and token signing |
| `GROQ_API_KEY` / `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | AI itinerary generation and chat plan edits; tried in that order |
| `TRAVELPAYOUTS_API_KEY` / `IGNAV_API_KEY` | Real flight fares |
| `MAIL_USER`, `MAIL_PASS` | Password-reset codes, trip confirmations and share invitations by email |
| `SSLCZ_STORE_ID`, `SSLCZ_STORE_PASSWD`, `SSLCZ_IS_LIVE`, `PUBLIC_API_URL` | Card and mobile-wallet payments; bookings stay demonstration reservations without them |
| `CLOUDINARY_*` | Place photographs |
| `TRUST_PROXY` | Set to `1` behind Vercel or another proxy so rate limits see the visitor's address |

### Email

Mail goes out over Gmail SMTP. `MAIL_PASS` must be a Google
[App Password](https://myaccount.google.com/apppasswords), not the account
password. Leave `MAIL_USER` and `MAIL_PASS` blank and nothing is sent: the
server logs the email instead and, outside production, the reset page shows the
code so the flow still works offline.

### Payments without a merchant account

`npm run demo:gateway --prefix tourgenie-server` starts a local stand-in for
SSLCommerz, and `npm run dev:demo-pay --prefix tourgenie-server` starts the API
pointed at it, so the whole pay-and-confirm flow can be tried offline.

---

## Scripts

**Backend** (`tourgenie-server`)

| Command | What it does |
|---|---|
| `npm run dev` | API with file watching |
| `npm run seed` | Catalogue, demo accounts and content; safe to rerun |
| `npm run seed:catalog` | Reference data only |
| `npm run seed:demo` | Demo accounts and content only |
| `npm run seed:weather` | Refresh climate normals and the forecast window |
| `npm run db:verify` | One query per feature; prints pass/fail and a collection census |
| `npm test` | API tests; each suite uses and drops its own database |

**Frontend** (`tourgenie-ai`)

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Production build into `dist/` |
| `npm run lint` | oxlint |

---

## Deploying to Vercel

The repository root is one Vercel project: `vercel.json` builds the client into
`tourgenie-ai/dist` and serves the API from `api/index.js` under `/api`, on the
same origin, so the client needs no API URL.

1. Import the repository in Vercel with the root directory left as `/`.
2. Add the environment variables above (at least `MONGODB_URI`, `JWT_SECRET`,
   `CLIENT_URL` set to the deployed address, and `TRUST_PROXY=1`).
3. In MongoDB Atlas, allow connections from anywhere (`0.0.0.0/0`), since
   Vercel functions have no fixed address.
4. Deploy, then run the seed once from your machine against the same
   `MONGODB_URI`.

---

## Course project

CSE 327, Section 07, Fall 2026. Not a production service — the seeded
accounts, demo content and the mailbox used for codes are placeholders for a
real deployment.
