"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentDTO, ConversationDTO, MessageDTO } from "@/types/api";
import {
  getCurrentAgent,
  isApiClientError,
  isUnauthorizedError,
  listConversations,
  logout,
  markConversationRead,
  type ListConversationsParams,
} from "@/lib/apiClient";
import { avatarTone, cn, getInitials } from "@/lib/format";
import LoginForm, { LogoMark } from "@/components/LoginForm";
import ConversationList, { type InboxFilter } from "@/components/ConversationList";
import ChatThread from "@/components/ChatThread";
import Composer from "@/components/Composer";
import NewChatModal from "@/components/NewChatModal";

const POLL_INTERVAL_MS = 4000;
const SEARCH_DEBOUNCE_MS = 300;

type BootState = { phase: "loading" } | { phase: "error"; message: string } | { phase: "ready" };

function toListParams(filter: InboxFilter, search: string): ListConversationsParams {
  return {
    status: filter === "resolved" ? "resolved" : "active",
    unread: filter === "unread",
    search,
    sort: "recent",
    limit: 100,
  };
}

function byRecentActivity(a: ConversationDTO, b: ConversationDTO): number {
  const timeA = a.lastMessageAt ? Date.parse(a.lastMessageAt) : 0;
  const timeB = b.lastMessageAt ? Date.parse(b.lastMessageAt) : 0;
  return timeB - timeA;
}

function TopBar({ agent, onLogout, loggingOut }: { agent: AgentDTO; onLogout: () => void; loggingOut: boolean }) {
  return (
    <header className="glass z-10 flex h-16 shrink-0 items-center justify-between border-b border-slate-200/70 px-4 sm:px-6">
      <div className="flex items-center gap-3">
        <LogoMark className="h-9 w-9" />
        <span className="text-lg font-semibold tracking-tight text-slate-900">Threadly</span>
      </div>

      <div className="flex items-center gap-3">
        <div className="hidden text-right sm:block">
          <p className="text-sm font-medium leading-tight text-slate-800">{agent.name}</p>
          <p className="text-xs text-slate-500">{agent.email}</p>
        </div>
        <span
          className={cn(
            "inline-flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold",
            avatarTone(agent.id)
          )}
          aria-hidden="true"
        >
          {getInitials(agent.name)}
        </span>
        <button
          type="button"
          onClick={onLogout}
          disabled={loggingOut}
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-600 shadow-sm transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-60"
        >
          {loggingOut ? "Signing out…" : "Sign out"}
        </button>
      </div>
    </header>
  );
}

function EmptyChatState() {
  return (
    <div className="flex max-w-sm flex-col items-center px-6 text-center animate-fade-up">
      <div className="relative mb-6 h-24 w-28">
        <div className="absolute left-0 top-2 h-14 w-20 rounded-2xl rounded-bl-md bg-white shadow-soft" />
        <div className="absolute bottom-0 right-0 h-14 w-20 rounded-2xl rounded-br-md bg-brand-gradient shadow-glow" />
      </div>
      <h2 className="text-xl font-semibold text-slate-800">Select a conversation</h2>
      <p className="mt-2 text-sm text-slate-500">
        Pick a customer from the inbox to read the chat and reply. New messages show up here as they arrive.
      </p>
    </div>
  );
}

function Dashboard({
  agent,
  onLogout,
  onSessionExpired,
}: {
  agent: AgentDTO;
  onLogout: () => Promise<void>;
  onSessionExpired: () => void;
}) {
  const [loggingOut, setLoggingOut] = useState(false);
  const [filter, setFilter] = useState<InboxFilter>("active");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [conversations, setConversations] = useState<ConversationDTO[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ConversationDTO | null>(null);
  /** Open new-chat dialog; `reengage` is set when re-opening an expired conversation (phone locked). */
  const [newChat, setNewChat] = useState<{ reengage: ConversationDTO | null } | null>(null);
  const requestCounter = useRef(0);
  const selectedIdRef = useRef<string | null>(null);

  useEffect(() => {
    selectedIdRef.current = selected?.id ?? null;
  }, [selected]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [search]);

  const refreshConversations = useCallback(async (): Promise<void> => {
    requestCounter.current += 1;
    const requestId = requestCounter.current;
    try {
      const data = await listConversations(toListParams(filter, debouncedSearch));
      if (requestId !== requestCounter.current) {
        return;
      }
      // The conversation being viewed is read by definition, so never flash a badge on it.
      const openId = selectedIdRef.current;
      setConversations(
        openId && !document.hidden
          ? data.map((item) => (item.id === openId && item.unreadCount > 0 ? { ...item, unreadCount: 0 } : item))
          : data
      );
      setListError(null);
    } catch (error) {
      if (requestId !== requestCounter.current) {
        return;
      }
      if (isUnauthorizedError(error)) {
        onSessionExpired();
        return;
      }
      setListError(isApiClientError(error) ? error.message : "Could not load conversations.");
    } finally {
      if (requestId === requestCounter.current) {
        setListLoading(false);
      }
    }
  }, [filter, debouncedSearch, onSessionExpired]);

  // Load now, then keep the inbox fresh while the tab is visible.
  useEffect(() => {
    void refreshConversations();

    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void refreshConversations();
      }
    }, POLL_INTERVAL_MS);

    function handleVisibility(): void {
      if (!document.hidden) {
        void refreshConversations();
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [refreshConversations]);

  // Keep the open conversation's header data (window, status) fresh from each refresh.
  useEffect(() => {
    if (!selected) {
      return;
    }
    const fresh = conversations.find((conversation) => conversation.id === selected.id);
    if (fresh && fresh !== selected) {
      setSelected(fresh);
    }
  }, [conversations, selected]);

  const handleFilterChange = useCallback(
    (next: InboxFilter): void => {
      if (next === filter) {
        return;
      }
      setListLoading(true);
      setFilter(next);
    },
    [filter]
  );

  const handleSelect = useCallback((conversation: ConversationDTO): void => {
    setSelected({ ...conversation, unreadCount: 0 });
    if (conversation.unreadCount > 0) {
      setConversations((previous) =>
        previous.map((item) => (item.id === conversation.id ? { ...item, unreadCount: 0 } : item))
      );
      markConversationRead(conversation.id).catch(() => undefined);
    }
  }, []);

  const handleMarkedRead = useCallback((conversationId: string): void => {
    setConversations((previous) =>
      previous.map((item) => (item.id === conversationId && item.unreadCount > 0 ? { ...item, unreadCount: 0 } : item))
    );
  }, []);

  /** After an agent reply: show it as the inbox preview, move the chat to the top, then confirm with the server. */
  const handleMessageSent = useCallback(
    (message: MessageDTO): void => {
      setConversations((previous) =>
        previous
          .map((item) =>
            item.id === message.conversationId
              ? { ...item, lastMessageText: message.body, lastMessageAt: message.timestamp }
              : item
          )
          .sort(byRecentActivity)
      );
      void refreshConversations();
    },
    [refreshConversations]
  );

  const handleRetry = useCallback((): void => {
    setListLoading(true);
    void refreshConversations();
  }, [refreshConversations]);
 


    /** After a template send: show the chat at the top, select it, then confirm with the server. */
  const handleChatCreated = useCallback(
    (conversation: ConversationDTO): void => {
      setNewChat(null);
      // The new/reopened chat is `open` with recent activity, so make sure no filter/search hides it.
      setFilter("active");
      setSearch("");
      setDebouncedSearch("");
      setConversations((previous) =>
        [conversation, ...previous.filter((item) => item.id !== conversation.id)].sort(byRecentActivity)
      );
      setSelected({ ...conversation, unreadCount: 0 });
      void refreshConversations();
    },
    [refreshConversations]
  );
  async function handleLogout(): Promise<void> {
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="flex h-dvh flex-col">
      <TopBar agent={agent} onLogout={handleLogout} loggingOut={loggingOut} />

      <div className="flex min-h-0 flex-1">
        <aside
          className={cn(
            "min-h-0 w-full flex-col border-r border-slate-200/70 bg-white md:flex md:w-[360px] md:shrink-0",
            selected ? "hidden" : "flex"
          )}
        >
          <ConversationList
            conversations={conversations}
            selectedId={selected?.id ?? null}
            loading={listLoading}
            error={listError}
            filter={filter}
            search={search}
            onFilterChange={handleFilterChange}
            onSearchChange={setSearch}
            onSelect={handleSelect}
            onRetry={handleRetry}
            onNewChat={() => setNewChat({ reengage: null })}
          />
        </aside>

        <section className={cn("chat-wallpaper min-w-0 flex-1 flex-col", selected ? "flex" : "hidden md:flex")}>
          {selected ? (
            <ChatThread
              key={selected.id}
              conversation={selected}
              onBack={() => setSelected(null)}
              onSessionExpired={onSessionExpired}
              onMarkedRead={handleMarkedRead}
              footer={({ onMessageSent }) => (
                <Composer
                  conversation={selected}
                  onSent={(message) => {
                    onMessageSent(message);
                    handleMessageSent(message);
                  }}
                  onSessionExpired={onSessionExpired}
                  onWindowClosed={() => void refreshConversations()}
                  onSendTemplate={() => setNewChat({ reengage: selected })}
                />
              )}
            />
          ) : (
            <div className="flex flex-1 items-center justify-center">
              <EmptyChatState />
            </div>
          )}
        </section>
      </div>

      {newChat && (
        <NewChatModal
          initialPhone={newChat.reengage?.waId ?? ""}
          initialName={newChat.reengage?.customerName ?? ""}
          lockPhone={newChat.reengage !== null}
          onClose={() => setNewChat(null)}
          onCreated={handleChatCreated}
          onSessionExpired={onSessionExpired}
        />
      )}
    </div>
  );
}

export default function HomePage() {
  const [boot, setBoot] = useState<BootState>({ phase: "loading" });
  const [agent, setAgent] = useState<AgentDTO | null>(null);

  const bootstrap = useCallback(async (): Promise<void> => {
    setBoot({ phase: "loading" });
    try {
      setAgent(await getCurrentAgent());
      setBoot({ phase: "ready" });
    } catch (error) {
      setBoot({
        phase: "error",
        message: isApiClientError(error) ? error.message : "Could not start the app.",
      });
    }
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const handleLogout = useCallback(async (): Promise<void> => {
    try {
      await logout();
    } finally {
      setAgent(null);
    }
  }, []);

  const handleSessionExpired = useCallback((): void => {
    setAgent(null);
  }, []);

  if (boot.phase === "loading") {
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <LogoMark className="h-14 w-14 animate-pulse" />
      </main>
    );
  }

  if (boot.phase === "error") {
    return (
      <main className="flex min-h-dvh items-center justify-center px-6">
        <div className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-soft animate-pop-in">
          <h1 className="text-lg font-semibold text-slate-900">Can&apos;t reach Threadly</h1>
          <p className="mt-2 text-sm text-slate-500">{boot.message}</p>
          <button
            type="button"
            onClick={() => void bootstrap()}
            className="mt-6 w-full rounded-xl bg-brand-gradient px-4 py-2.5 text-sm font-semibold text-white shadow-glow transition hover:brightness-110"
          >
            Try again
          </button>
        </div>
      </main>
    );
  }

  if (!agent) {
    return <LoginForm onSuccess={setAgent} />;
  }

  return <Dashboard agent={agent} onLogout={handleLogout} onSessionExpired={handleSessionExpired} />;
}