import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { asyncHandler } from "../utils/asyncHandler.js";

// Staff roles, least to most powerful. Travellers are everyone else.
export const ROLES = ["traveler", "moderator", "admin", "owner"];

export const protect = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Please log in to continue" });
  }

  let decoded;
  try {
    decoded = jwt.verify(header.slice(7), process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ message: "Your session has expired. Please log in again." });
  }

  const user = await User.findById(decoded.id);
  if (!user || !user.is_active || (decoded.tv ?? 0) !== (user.token_version || 0)) {
    return res.status(401).json({ message: "Your account or session is no longer active" });
  }

  req.user = user;
  next();
});

// For routes that anyone may read but that answer a little differently when
// you're signed in (the community feed marks your own likes and shows you your
// own posts awaiting moderation). A missing or stale token is not an error
// here: the request simply carries on as a guest.
export const optionalAuth = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) {
    try {
      const decoded = jwt.verify(header.slice(7), process.env.JWT_SECRET);
      const user = await User.findById(decoded.id);
      if (user && user.is_active && (decoded.tv ?? 0) === (user.token_version || 0)) req.user = user;
    } catch {
      // An expired or forged token reads as signed out.
    }
  }
  next();
});

/**
 * Lets the request through only for the given roles. Use after protect.
 * The answer to anyone else is 403, not 404: the route exists, and saying so
 * costs nothing since every staff route sits under /api/admin anyway.
 */
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ message: "Please log in to continue" });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: "You don't have permission to do that" });
    }
    next();
  };
}
