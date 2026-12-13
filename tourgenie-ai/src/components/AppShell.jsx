import { Link, NavLink } from "react-router-dom";
import { Compass, LogOut, Languages, Settings, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import ChatDock from "./ChatDock";
import NotificationBell from "./NotificationBell";
import ThemeToggle from "./ThemeToggle";
import CommandPalette from "./CommandPalette";
import { useLanguage } from "../context/LanguageContext";

const STAFF_ROLES = ["moderator", "admin", "owner"];

const NAV_LINKS = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/plan", label: "Plan a trip" },
  { to: "/itinerary", label: "Itinerary" },
  { to: "/map", label: "Map" },
  { to: "/hotels", label: "Hotels" },
  { to: "/booking", label: "Booking" },
  { to: "/budget", label: "Budget" },
  { to: "/weather", label: "Weather" },
  { to: "/chat", label: "Assistant" },
  { to: "/destinations", label: "Destinations" },
  { to: "/documents", label: "Documents" },
  { to: "/community", label: "Community" },
];

// FR-17 — the language switcher. Languages come from the API; the choice is
// remembered and applies instantly, right-to-left included.
function LanguageSwitcher() {
  const { lang, setLang, languages } = useLanguage();
  if (languages.length < 2) return null;
  return (
    <label className="hidden md:flex items-center gap-1.5 text-sm text-ink-600 cursor-pointer">
      <Languages className="w-4 h-4 text-teal-dark" />
      <select
        value={lang}
        onChange={(e) => setLang(e.target.value)}
        className="bg-transparent text-sm text-ink-900 focus:outline-none cursor-pointer"
        aria-label="Language"
      >
        {languages.map((l) => (
          <option key={l.lang} value={l.lang}>
            {l.native_label}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function AppShell({ title, subtitle, children }) {
  const { user, logout } = useAuth();

  return (
    <div className="min-h-screen bg-paper text-ink-900">
      <header className="border-b border-sand bg-surface">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6 min-w-0">
            <Link to="/" className="flex items-center gap-2 font-display text-lg shrink-0">
              <Compass className="w-5 h-5 text-teal-dark" />
              TourGenie <span className="text-sunset">AI</span>
            </Link>
            {/* Scrolls sideways on a narrow screen rather than wrapping the header. */}
            <nav className="flex items-center gap-4 min-w-0 overflow-x-auto whitespace-nowrap">
              {NAV_LINKS.map((link) => (
                <NavLink
                  key={link.to}
                  to={link.to}
                  className={({ isActive }) =>
                    `text-sm font-medium ${isActive ? "text-teal-dark" : "text-ink-600 hover:text-ink-900"}`
                  }
                >
                  {link.label}
                </NavLink>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {STAFF_ROLES.includes(user?.role) && (
              <Link
                to="/admin"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-dark hover:text-ink-900"
              >
                <ShieldCheck className="w-4 h-4" /> <span className="hidden sm:inline">Admin console</span>
              </Link>
            )}
            <LanguageSwitcher />
            <ThemeToggle />
            {user && <NotificationBell />}
            <NavLink to="/settings" aria-label="Settings" title="Settings" className="text-ink-600 hover:text-ink-900">
              <Settings className="w-4 h-4" />
            </NavLink>
            <span className="hidden lg:inline text-sm text-ink-600">{user?.name}</span>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-2 text-sm text-ink-600 hover:text-sunset-dark"
            >
              <LogOut className="w-4 h-4" /> Log out
            </button>
          </div>
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-6 py-10">
        <div className="mb-8">
          <h1 className="font-display text-3xl text-ink-900">{title}</h1>
          {subtitle && <p className="text-ink-600 mt-2">{subtitle}</p>}
        </div>
        {children}
      </main>
      {/* The assistant, one tap away on every signed-in page. */}
      {user && <ChatDock />}
      {/* Ctrl/Cmd-K: every screen and trip a few keystrokes away. */}
      {user && <CommandPalette />}
    </div>
  );
}
