"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ConversationDTO, MessageDTO } from "@/types/api";
import {
  getMessages,
  isApiClientError,
  isUnauthorizedError,
  markConversationRead,
} from "@/lib/apiClient";
import {
  cn,
  formatDayLabel,
  formatPhone,
  formatWindowRemaining,
  getDisplayName,
  isSameDay,
} from "@/lib/format";
import { Avatar } from "@/components/ConversationList";
import MessageBubble from "@/components/MessageBubble";

const PAGE_SIZE = 30;
const POLL_INTERVAL_MS = 3000;
const NEAR_BOTTOM_PX = 120;
const GROUP_GAP_MS = 5 * 60 * 1000;
const WINDOW_WARNING_MS = 60 * 60 * 1000;

/* ------------------------------ Message helpers ------------------------------ */

function compareMessages(a: MessageDTO, b: MessageDTO): number {
  const diff = Date.parse(a.timestamp) - Date.parse(b.timestamp);
  if (diff !== 0) {
    return diff;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

interface MergeResult {
  merged: MessageDTO[];
  added: MessageDTO[];
  changed: boolean;
}

/** Upserts `incoming` into `existing` by id. Returns the same array reference when nothing changed. */
function mergeMessages(existing: MessageDTO[], incoming: MessageDTO[]): MergeResult {
  const byId = new Map<string, MessageDTO>();
  for (const message of existing) {
    byId.set(message.id, message);
  }

  const added: MessageDTO[] = [];
  let changed = false;

  for (const message of incoming) {
    const previous = byId.get(message.id);
    if (!previous) {
      byId.set(message.id, message);
      added.push(message);
      changed = true;
    } else if (
      previous.status !== message.status ||
      previous.waMessageId !== message.waMessageId ||
      previous.errorCode !== message.errorCode ||
      previous.errorMessage !== message.errorMessage ||
      previous.body !== message.body
    ) {
      byId.set(message.id, message);
      changed = true;
    }
  }

  if (!changed) {
    return { merged: existing, added, changed: false };
  }
  return { merged: Array.from(byId.values()).sort(compareMessages), added, changed: true };
}

function inSameGroup(a: MessageDTO, b: MessageDTO): boolean {
  return (
    a.direction === b.direction &&
    isSameDay(a.timestamp, b.timestamp) &&
    Math.abs(Date.parse(b.timestamp) - Date.parse(a.timestamp)) < GROUP_GAP_MS
  );
}

function useNow(intervalMs: number): Date {
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/* ------------------------------- Small pieces -------------------------------- */

function DayDivider({ label }: { label: string }) {
  return (
    <div className="my-4 flex justify-center">
      <span className="rounded-full bg-white/90 px-3 py-1 text-xs font-medium text-slate-500 shadow-soft">{label}</span>
    </div>
  );
}

function ThreadSkeleton() {
  const rows = [
    { side: "left", width: "w-48" },
    { side: "left", width: "w-64" },
    { side: "right", width: "w-52" },
    { side: "left", width: "w-40" },
    { side: "right", width: "w-60" },
    { side: "right", width: "w-36" },
  ] as const;

  return (
    <div className="space-y-3 pt-2" aria-busy="true" aria-label="Loading messages">
      {rows.map((row, index) => (
        <div key={index} className={cn("flex", row.side === "right" ? "justify-end" : "justify-start")}>
          <div className={cn("skeleton h-11 max-w-[80%] rounded-2xl", row.width)} />
        </div>
      ))}
    </div>
  );
}

function EmptyThread() {
  return (
    <div className="flex flex-col items-center px-6 py-20 text-center animate-fade-up">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-brand-600 shadow-soft">
        <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
        </svg>
      </div>
      <p className="text-sm font-semibold text-slate-800">No messages yet</p>
      <p className="mt-1 text-sm text-slate-500">Messages in this conversation will appear here.</p>
    </div>
  );
}

/* ---------------------------------- Thread ----------------------------------- */

export interface ChatThreadControls {
  /** Pass the message returned by the send API so it shows up (and scrolls into view) immediately. */
  onMessageSent: (message: MessageDTO) => void;
}

interface ChatThreadProps {
  conversation: ConversationDTO;
  onBack: () => void;
  onSessionExpired: () => void;
  /** Called after the thread marks the conversation as read, so the inbox badge can clear. */
  onMarkedRead: (conversationId: string) => void;
  /** Rendered under the messages (the composer goes here). */
  footer?: (controls: ChatThreadControls) => React.ReactNode;
}

export default function ChatThread({
  conversation,
  onBack,
  onSessionExpired,
  onMarkedRead,
  footer,
}: ChatThreadProps) {
  const conversationId = conversation.id;

  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);
  const [freshIds, setFreshIds] = useState<ReadonlySet<string>>(() => new Set<string>());
  const [unseen, setUnseen] = useState(0);

  const messagesRef = useRef<MessageDTO[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const restoreRef = useRef<{ height: number; top: number } | null>(null);
  const initialScrolledRef = useRef(false);
  const loadedRef = useRef(false);
  const pollingRef = useRef(false);
  const needsReadRef = useRef(false);
  const callbacksRef = useRef({ onSessionExpired, onMarkedRead });

  useEffect(() => {
    callbacksRef.current = { onSessionExpired, onMarkedRead };
  });

  const now = useNow(30_000);

  const commit = useCallback((next: MessageDTO[]): void => {
    messagesRef.current = next;
    setMessages(next);
  }, []);

  const markFresh = useCallback((added: MessageDTO[]): void => {
    if (added.length === 0) {
      return;
    }
    setFreshIds((previous) => {
      const next = new Set<string>(previous);
      added.forEach((message) => next.add(message.id));
      return next;
    });
  }, []);

  /** Marks the conversation read once the tab is visible and a new customer message has arrived. */
  const flushRead = useCallback(async (): Promise<void> => {
    if (!needsReadRef.current || document.hidden) {
      return;
    }
    needsReadRef.current = false;
    try {
      await markConversationRead(conversationId);
      callbacksRef.current.onMarkedRead(conversationId);
    } catch {
      needsReadRef.current = true;
    }
  }, [conversationId]);

  /** Merges a freshly fetched newest page. Brand-new inbound messages trigger read receipts and the "new" pill. */
  const applyLatest = useCallback(
    (items: MessageDTO[]): void => {
      const result = mergeMessages(messagesRef.current, items);
      if (!result.changed) {
        return;
      }
      commit(result.merged);
      if (result.added.length === 0) {
        return;
      }
      markFresh(result.added);
      const inbound = result.added.filter((message) => message.direction === "inbound");
      if (inbound.length > 0) {
        needsReadRef.current = true;
        if (!stickToBottomRef.current) {
          setUnseen((count) => count + inbound.length);
        }
      }
    },
    [commit, markFresh]
  );

  const loadInitial = useCallback(async (): Promise<void> => {
    setLoading(true);
    setLoadError(null);
    try {
      const page = await getMessages(conversationId, { limit: PAGE_SIZE });
      commit(mergeMessages([], page.items).merged);
      setNextCursor(page.nextCursor);
      loadedRef.current = true;
    } catch (error) {
      if (isUnauthorizedError(error)) {
        callbacksRef.current.onSessionExpired();
        return;
      }
      setLoadError(isApiClientError(error) ? error.message : "Could not load messages.");
    } finally {
      setLoading(false);
    }
  }, [conversationId, commit]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  // Live updates: new messages and delivery ticks.
  useEffect(() => {
    async function poll(): Promise<void> {
      if (document.hidden || !loadedRef.current || pollingRef.current) {
        return;
      }
      pollingRef.current = true;
      try {
        const page = await getMessages(conversationId, { limit: PAGE_SIZE });
        applyLatest(page.items);
        await flushRead();
      } catch (error) {
        if (isUnauthorizedError(error)) {
          callbacksRef.current.onSessionExpired();
        }
      } finally {
        pollingRef.current = false;
      }
    }

    const timer = window.setInterval(() => void poll(), POLL_INTERVAL_MS);
    function handleVisibility(): void {
      if (!document.hidden) {
        void poll();
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [conversationId, applyLatest, flushRead]);

  // Scroll management: first paint at the bottom, follow new messages, keep position when older ones load.
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }

    const restore = restoreRef.current;
    if (restore) {
      element.scrollTop = element.scrollHeight - restore.height + restore.top;
      restoreRef.current = null;
      return;
    }

    if (messages.length === 0) {
      return;
    }

    if (!initialScrolledRef.current) {
      element.scrollTop = element.scrollHeight;
      initialScrolledRef.current = true;
      return;
    }

    if (stickToBottomRef.current) {
      element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
    }
  }, [messages]);

  function handleScroll(): void {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    const nearBottom = distance < NEAR_BOTTOM_PX;
    stickToBottomRef.current = nearBottom;
    if (nearBottom) {
      setUnseen((count) => (count === 0 ? count : 0));
    }
  }

  function jumpToLatest(): void {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    stickToBottomRef.current = true;
    setUnseen(0);
    element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
  }

  async function loadOlder(): Promise<void> {
    if (!nextCursor || loadingOlder) {
      return;
    }
    setLoadingOlder(true);
    setOlderError(null);
    try {
      const page = await getMessages(conversationId, { limit: PAGE_SIZE, cursor: nextCursor });
      const result = mergeMessages(messagesRef.current, page.items);
      const element = scrollRef.current;
      if (result.changed) {
        if (element) {
          restoreRef.current = { height: element.scrollHeight, top: element.scrollTop };
        }
        commit(result.merged);
      }
      setNextCursor(page.nextCursor);
    } catch (error) {
      if (isUnauthorizedError(error)) {
        callbacksRef.current.onSessionExpired();
        return;
      }
      setOlderError(isApiClientError(error) ? error.message : "Could not load earlier messages.");
    } finally {
      setLoadingOlder(false);
    }
  }

  const addMessage = useCallback(
    (message: MessageDTO): void => {
      const result = mergeMessages(messagesRef.current, [message]);
      stickToBottomRef.current = true;
      setUnseen(0);
      if (result.changed) {
        commit(result.merged);
        markFresh(result.added);
      }
    },
    [commit, markFresh]
  );

  const name = getDisplayName(conversation.customerName, conversation.customerPhone);
  const windowState = formatWindowRemaining(conversation.windowExpiresAt, now);
  const remainingMs = conversation.windowExpiresAt ? Date.parse(conversation.windowExpiresAt) - now.getTime() : 0;
  const closing = windowState.open && remainingMs < WINDOW_WARNING_MS;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="glass z-10 flex h-16 shrink-0 items-center gap-3 border-b border-slate-200/70 px-3 sm:px-4">
        <button
          type="button"
          onClick={onBack}
          className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 md:hidden"
          aria-label="Back to inbox"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>

        <Avatar name={name} seed={conversation.waId} />

        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-900">{name}</p>
          <p className="flex items-center gap-2 truncate text-xs text-slate-500">
            <span className="truncate">{formatPhone(conversation.customerPhone)}</span>
            {conversation.status !== "open" && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                  conversation.status === "pending" ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-500"
                )}
              >
                {conversation.status}
              </span>
            )}
          </p>
        </div>

        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
            !windowState.open
              ? "bg-slate-100 text-slate-500"
              : closing
                ? "bg-amber-50 text-amber-700"
                : "bg-brand-50 text-brand-700"
          )}
          title="Free-form replies are allowed for 24 hours after the customer's last message"
        >
          <span
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              !windowState.open ? "bg-slate-400" : closing ? "animate-pulse bg-amber-500" : "bg-brand-500"
            )}
          />
          {windowState.label}
        </span>
      </header>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="scroll-thin h-full overflow-y-auto px-3 py-4 sm:px-6"
        >
          <div className="mx-auto flex max-w-3xl flex-col">
            {nextCursor && !loading && (
              <div className="mb-2 flex justify-center">
                <button
                  type="button"
                  onClick={() => void loadOlder()}
                  disabled={loadingOlder}
                  className="rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-brand-700 shadow-soft transition hover:bg-brand-50 disabled:opacity-60"
                >
                  {loadingOlder ? "Loading…" : "Load earlier messages"}
                </button>
              </div>
            )}

            {olderError && (
              <p role="alert" className="mb-2 text-center text-xs text-rose-600">
                {olderError}
              </p>
            )}

            {loading ? (
              <ThreadSkeleton />
            ) : loadError ? (
              <div
                role="alert"
                className="mx-auto mt-10 flex max-w-sm flex-col items-center gap-3 rounded-2xl bg-white p-6 text-center shadow-soft animate-pop-in"
              >
                <p className="text-sm text-slate-600">{loadError}</p>
                <button
                  type="button"
                  onClick={() => void loadInitial()}
                  className="rounded-xl bg-brand-gradient px-4 py-2 text-sm font-semibold text-white shadow-glow transition hover:brightness-110"
                >
                  Try again
                </button>
              </div>
            ) : messages.length === 0 ? (
              <EmptyThread />
            ) : (
              messages.map((message, index) => {
                const previous = messages[index - 1];
                const newDay = !previous || !isSameDay(previous.timestamp, message.timestamp);
                const firstInGroup = newDay || !inSameGroup(previous, message);

                return (
                  <Fragment key={message.id}>
                    {newDay && <DayDivider label={formatDayLabel(message.timestamp, now)} />}
                    <MessageBubble message={message} firstInGroup={firstInGroup} isNew={freshIds.has(message.id)} />
                  </Fragment>
                );
              })
            )}
          </div>
        </div>

        {unseen > 0 && (
          <button
            type="button"
            onClick={jumpToLatest}
            className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-lift transition hover:bg-slate-800 animate-pop-in"
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 5v14M6 13l6 6 6-6" />
            </svg>
            {unseen} new {unseen === 1 ? "message" : "messages"}
          </button>
        )}
      </div>

      {footer?.({ onMessageSent: addMessage })}
    </div>
  );
}