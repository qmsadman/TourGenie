import { useEffect, useRef, useState } from "react";
import { authApi } from "../lib/api";
import { useTheme } from "../context/ThemeContext";
import { useLanguage } from "../context/LanguageContext";

// "Sign in with Google" — federated login through Google Identity Services.
//
// Google draws the button itself, inside an iframe it controls; this
// component only loads Google's script, asks it to render into a div, and
// hands the resulting ID token (`credential`) to `onCredential`. The server
// verifies that token; nothing here is trusted on its own.
//
// The client ID comes from the API (GET /auth/providers), so it is configured
// once, in the server's .env. With none configured the component renders
// nothing, and the login page looks exactly as it did before.

const SCRIPT_SRC = "https://accounts.google.com/gsi/client";
let scriptPromise = null;
let providersPromise = null;

function loadGoogleScript() {
  if (window.google?.accounts?.id) return Promise.resolve();
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null; // let a later mount try again
      reject(new Error("Couldn't reach Google. Check your connection and try again."));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

// Only a found client ID is remembered. "Not configured" (or a failed
// request) is asked again on the next mount, so a server that gains a
// GOOGLE_CLIENT_ID shows the button without a hard reload of the page.
function loadClientId() {
  providersPromise ??= authApi
    .providers()
    .then((providers) => {
      const id = providers?.google?.client_id || null;
      if (!id) providersPromise = null;
      return id;
    })
    .catch(() => {
      providersPromise = null;
      return null;
    });
  return providersPromise;
}

/**
 * @param {(credential: string) => Promise<void>} onCredential  called with Google's ID token
 * @param {(message: string) => void} onError  shown by the page in its usual error banner
 * @param {"signin_with" | "signup_with" | "continue_with"} text  the label Google prints
 */
export default function GoogleSignInButton({ onCredential, onError, text = "continue_with", disabled = false }) {
  const containerRef = useRef(null);
  const [clientId, setClientId] = useState(null);
  const [busy, setBusy] = useState(false);
  const { isDark } = useTheme();
  // Without a locale Google labels the button in the visitor's browser or
  // Google-account language, which can differ from the language TourGenie
  // is showing. Passing the app's own language keeps the two in step.
  const { lang } = useLanguage();

  // The latest handlers, read when Google calls back. Google keeps the
  // callback it was initialised with, so passing the props directly would
  // freeze them at the first render.
  const handlers = useRef({ onCredential, onError });
  handlers.current = { onCredential, onError };

  useEffect(() => {
    let cancelled = false;
    loadClientId().then((id) => {
      if (!cancelled) setClientId(id);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!clientId || !containerRef.current) return;
    let cancelled = false;

    loadGoogleScript()
      .then(() => {
        if (cancelled || !containerRef.current) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          ux_mode: "popup",
          callback: async ({ credential }) => {
            if (!credential) {
              handlers.current.onError?.("Google didn't return a sign-in. Please try again.");
              return;
            }
            setBusy(true);
            try {
              await handlers.current.onCredential(credential);
            } catch (err) {
              handlers.current.onError?.(err.message || "Google sign-in failed");
            } finally {
              setBusy(false);
            }
          },
        });
        containerRef.current.innerHTML = "";
        window.google.accounts.id.renderButton(containerRef.current, {
          type: "standard",
          theme: isDark ? "filled_black" : "outline",
          size: "large",
          shape: "rectangular",
          text,
          logo_alignment: "center",
          locale: lang || "en",
          // Google caps the width at 400px and wants a number, not "100%".
          width: Math.min(400, Math.max(200, containerRef.current.offsetWidth || 320)),
        });
      })
      .catch((err) => handlers.current.onError?.(err.message));

    return () => {
      cancelled = true;
    };
  }, [clientId, isDark, text, lang]);

  if (!clientId) return null;

  return (
    <div className="mt-5">
      <div className="flex items-center gap-3 mb-5">
        <span className="h-px flex-1 bg-ink-700" />
        <span className="text-xs uppercase tracking-wide text-paper/40">or</span>
        <span className="h-px flex-1 bg-ink-700" />
      </div>
      <div
        ref={containerRef}
        aria-busy={busy}
        className={`flex justify-center min-h-[44px] ${busy || disabled ? "opacity-60 pointer-events-none" : ""}`}
      />
    </div>
  );
}
