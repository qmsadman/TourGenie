import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { AuthProvider } from "./context/AuthContext.jsx";
import { ChatProvider } from "./context/ChatContext.jsx";
import { CurrencyProvider } from "./context/CurrencyContext.jsx";
import { ToastProvider } from "./context/ToastContext.jsx";
import { TripProvider } from "./context/TripContext.jsx";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <AuthProvider>
      <CurrencyProvider>
        <TripProvider>
          <ChatProvider>
            {/* Innermost, so anything below it can raise a toast and the
                viewport still portals out to the body. */}
            <ToastProvider>
              <App />
            </ToastProvider>
          </ChatProvider>
        </TripProvider>
      </CurrencyProvider>
    </AuthProvider>
  </StrictMode>,
);
