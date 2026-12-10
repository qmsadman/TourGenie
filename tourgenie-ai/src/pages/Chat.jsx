import { useState } from "react";
import { Link } from "react-router-dom";
import { Send, Loader2, AlertCircle } from "lucide-react";
import AppShell from "../components/AppShell";
import ChatThread from "../components/ChatThread";
import { useChat } from "../context/ChatContext";
import { useCurrentTrip } from "../context/TripContext";

// The roomy view of the same conversation the floating dock shows — both read
// from ChatContext, so a thread started in the dock continues here unchanged.
export default function Chat() {
  const { currentTripId } = useCurrentTrip();
  const { messages, quickActions, sending, error, send } = useChat();
  const [text, setText] = useState("");

  async function submit(e) {
    e.preventDefault();
    const value = text;
    setText("");
    try {
      await send(value);
    } catch {
      setText(value); // failed to send — don't lose what was typed
    }
  }

  return (
    <AppShell
      title="AI Chat Assistant"
      subtitle="Ask what a trip costs, check your budget and weather, or change your plan in plain words."
    >
      {!currentTripId && (
        <div className="max-w-3xl mx-auto mb-4 flex items-start gap-2 bg-sunset/10 border border-sunset/30 text-sunset-dark text-sm rounded-lg px-4 py-3">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            No trip selected — I can still estimate trips, but budget, weather and plan changes need one.{" "}
            <Link to="/dashboard" className="font-semibold underline">Pick one from your dashboard</Link>.
          </span>
        </div>
      )}

      <div className="max-w-3xl mx-auto card shadow-soft flex flex-col h-[calc(100vh-13rem)] min-h-[24rem] overflow-hidden">
        <ChatThread messages={messages} sending={sending} className="flex-1 p-6 space-y-4" />

        {error && (
          <div role="alert" className="px-6 pb-2 flex items-start gap-2 text-sunset-dark text-xs">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {error}
          </div>
        )}

        {quickActions.length > 0 && (
          <div className="px-6 pb-3 flex flex-wrap gap-2">
            {quickActions.map((c) => (
              <button
                key={c.code}
                onClick={() => send(c.label).catch(() => {})}
                disabled={sending}
                className="text-xs font-medium text-teal-dark bg-teal-light hover:bg-teal hover:text-paper-fixed disabled:opacity-50 px-3 py-1.5 rounded-full transition-colors"
              >
                {c.label}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={submit} className="flex items-center gap-2 border-t border-sand p-4">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            type="text"
            maxLength={1000}
            placeholder={'Try "3 days in Sajek for 4 people"'}
            aria-label="Message"
            disabled={sending}
            className="flex-1 text-sm bg-paper border border-sand rounded-full px-4 py-2.5 focus:outline-none focus:border-teal disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            className="w-10 h-10 shrink-0 rounded-full bg-sunset hover:bg-sunset-dark disabled:opacity-50 text-ink-fixed flex items-center justify-center transition-colors"
            aria-label="Send message"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </AppShell>
  );
}
