import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { chatApi } from "../lib/api";
import { useAuth } from "./AuthContext";
import { useCurrentTrip } from "./TripContext";

// The dock in AppShell can be opened from any page — but AppShell is rendered
// per page, so it unmounts on every navigation. Keeping the conversation here,
// above the router, is what lets the thread survive moving between pages.
const ChatContext = createContext(null);

export const GREETING = {
  role: "assistant",
  content:
    "Hello. Tell me where you'd like to go and for how long, and I'll estimate what it costs. With a trip open, ask how your budget stands or what the weather will be — or tell me what to change, like \"make it cheaper\" or \"what if it rains?\"",
};

export function ChatProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id || null;
  const { currentTripId } = useCurrentTrip();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([GREETING]);
  const [sessionId, setSessionId] = useState(null);
  const [quickActions, setQuickActions] = useState([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // Bumped whenever the assistant rewrites the itinerary. Pages that show
  // itinerary data watch this and refetch — the server deletes and recreates
  // every item on an edit, so the ids change and patching in place won't work.
  const [itineraryVersion, setItineraryVersion] = useState(0);
  // Lets the dock show a dot when a reply arrives while it's closed.
  const [unseen, setUnseen] = useState(false);

  const loadedFor = useRef(undefined);
  // Read inside send() without making it a dependency, so opening the dock
  // doesn't rebuild the callback mid-conversation.
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
    if (open) setUnseen(false);
  }, [open]);

  // Loaded once someone is signed in, not at page load, so signing in after
  // the app has started still brings the chips.
  useEffect(() => {
    if (!userId) {
      setQuickActions([]);
      return;
    }
    chatApi
      .quickActions()
      .then((res) => setQuickActions(res.quick_actions || []))
      .catch(() => setQuickActions([]));
  }, [userId]);

  // Each trip (and each account) has its own thread. Switching either swaps
  // the conversation, so nothing carries over to the next person or trip.
  useEffect(() => {
    const key = `${userId}|${currentTripId || ""}`;
    if (loadedFor.current === key) return;
    loadedFor.current = key;

    setMessages([GREETING]);
    setSessionId(null);
    setError("");
    if (!userId) setOpen(false);

    if (!userId) return;

    chatApi
      .session(currentTripId)
      .then((res) => {
        if (res.session?.messages?.length) {
          setMessages(res.session.messages);
          setSessionId(res.session._id);
        }
      })
      .catch(() => {});
  }, [userId, currentTripId]);

  const send = useCallback(
    async (msg) => {
      const trimmed = (msg || "").trim();
      if (!trimmed || sending) return;

      setError("");
      setMessages((m) => [...m, { role: "user", content: trimmed }]);
      setSending(true);

      try {
        const res = await chatApi.send(trimmed, currentTripId, sessionId);
        setSessionId(res.session_id);
        setMessages((m) => [
          ...m,
          {
            role: "assistant",
            content: res.reply,
            intent_code: res.intent_code,
            source: res.source,
            applied_changes: res.applied_changes,
          },
        ]);
        if (res.applied_changes) setItineraryVersion((v) => v + 1);
        // A reply that lands while the dock is shut gets a dot on the button.
        if (!openRef.current) setUnseen(true);
        return res;
      } catch (err) {
        setError(err.message || "Couldn't reach the assistant");
        // Drop the optimistic user bubble — it never got a reply.
        setMessages((m) => m.slice(0, -1));
        throw err;
      } finally {
        setSending(false);
      }
    },
    [currentTripId, sessionId, sending]
  );

  const value = useMemo(
    () => ({
      open, setOpen,
      messages, sessionId, quickActions,
      sending, error, setError,
      send,
      itineraryVersion,
      unseen, setUnseen,
    }),
    [open, messages, sessionId, quickActions, sending, error, send, itineraryVersion, unseen]
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat() {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error("useChat must be used inside ChatProvider");
  return ctx;
}
