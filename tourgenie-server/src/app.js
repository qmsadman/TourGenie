import express from "express";
import cors from "cors";
import morgan from "morgan";
import authRoutes from "./routes/authRoutes.js";
import tripRoutes from "./routes/tripRoutes.js";
import destinationRoutes from "./routes/destinationRoutes.js";
import hotelRoutes from "./routes/hotelRoutes.js";
import referenceRoutes from "./routes/referenceRoutes.js";
import expenseRoutes from "./routes/expenseRoutes.js";
import weatherRoutes from "./routes/weatherRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import itineraryRoutes from "./routes/itineraryRoutes.js";
import attractionRoutes from "./routes/attractionRoutes.js";
import flightRoutes from "./routes/flightRoutes.js";
import routeRoutes from "./routes/routeRoutes.js";
import tripRouteRoutes from "./routes/tripRouteRoutes.js";
import communityRoutes from "./routes/communityRoutes.js";
import reviewRoutes from "./routes/reviewRoutes.js";
import documentRoutes from "./routes/documentRoutes.js";
import nearbyRoutes from "./routes/nearbyRoutes.js";
import packingRoutes from "./routes/packingRoutes.js";
import reportRoutes from "./routes/reportRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import bookingRoutes from "./routes/bookingRoutes.js";
import hotelBookingRoutes from "./routes/hotelBookingRoutes.js";
import transportRoutes from "./routes/transportRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import { errorHandler, notFound } from "./middleware/errorHandler.js";

const app = express();

// The sign-in limiter counts failures per address, so `req.ip` has to be the
// visitor's and not the proxy's. Opt-in, because trusting a forwarded header
// that nobody is actually setting lets a caller claim any address it likes
// and walk straight past the limiter. Set TRUST_PROXY to the number of
// proxies in front of this process when deploying behind one.
//
// The value is validated rather than passed through. Express hands whatever
// it is given to proxy-addr, which parses it lazily — the first time anything
// reads `req.ip`. A typo therefore does not fail at boot with a clear message;
// it throws `invalid IP address` from inside a dependency on every request, so
// the whole API answers 500 and the stack trace never mentions the variable
// that caused it. TRUST_PROXY=a cost an afternoon of exactly that. A hop count
// or one of proxy-addr's named presets is accepted; anything else is refused
// here, loudly, and the app runs untrusting rather than not at all.
const PROXY_PRESETS = ["loopback", "linklocal", "uniquelocal"];

if (process.env.TRUST_PROXY) {
  const raw = process.env.TRUST_PROXY.trim();
  const hops = Number(raw);

  if (Number.isInteger(hops) && hops >= 0) {
    app.set("trust proxy", hops);
  } else if (PROXY_PRESETS.includes(raw)) {
    app.set("trust proxy", raw);
  } else {
    console.warn(
      `[config] Ignoring TRUST_PROXY="${raw}" — expected a hop count (e.g. 1) or one of ` +
        `${PROXY_PRESETS.join(", ")}. Proxy headers will not be trusted, so rate limiting ` +
        `will key on the proxy's address rather than the visitor's.`
    );
  }
}

const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({ origin: allowedOrigins }));
app.use(express.json());
app.use(morgan("dev"));
app.get("/api/health", (_req, res) => res.json({ status: "ok", service: "TourGenie API" }));
app.use("/api/auth", authRoutes);
app.use("/api/trips", tripRoutes);
app.use("/api/trips", expenseRoutes);
app.use("/api/trips", weatherRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/destinations", destinationRoutes);
app.use("/api/hotels", hotelRoutes);
app.use("/api/reference", referenceRoutes);
app.use("/api/attractions", attractionRoutes);
app.use("/api/flights", flightRoutes);
app.use("/api/routes", routeRoutes);
app.use("/api/community", communityRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/nearby", nearbyRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/bookings", bookingRoutes);
app.use("/api/hotel-bookings", hotelBookingRoutes); // FR-08 for accommodation
app.use("/api/transport", transportRoutes);
app.use("/api/payments", paymentRoutes); // FR-08 — SSLCommerz card/wallet payments
app.use("/api/notifications", notificationRoutes);
// These two declare their own /trips/:tripId/... paths and protect each route
// themselves, so they sit at the bare /api prefix.
app.use("/api", itineraryRoutes); // /api/trips/:tripId/itinerary
app.use("/api", tripRouteRoutes); // /api/trips/:tripId/route
app.use("/api", packingRoutes); // /api/trips/:tripId/packing-list
app.use(notFound);
app.use(errorHandler);

export default app;
