"use client";

import type { ConversationDTO } from "@/types/api";
import {
  avatarTone,
  cn,
  formatListTimestamp,
  formatUnread,
  getDisplayName,
  getInitials,
} from "@/lib/format";

export type InboxFilter = "active" | "unread" | "resolved";

const FILTERS: ReadonlyArray<{ id: InboxFilter; label: string }> = [
  { id: "active", label: "Active" },
  { id: "unread", label: "Unread" },
  { id: "resolved", label: "Resolved" },
];

const AVATAR_SIZES = {
  sm: "h-8 w-8 text-xs",
  md: "h-11 w-11 text-sm",
  lg: "h-12 w-12 text-base",
} as const;

/** Round initials avatar with a stable colour per customer. Reused by the chat header. */
export function Avatar({
  name,
  seed,
  size = "md",
  className,
}: {
  name: string;
  seed: string;
  size?: keyof typeof AVATAR_SIZES;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold",
        AVATAR_SIZES[size],
        avatarTone(seed),
        className
      )}
      aria-hidden="true"
    >
      {getInitials(name)}
    </span>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

function InboxIllustration() {
  return (
    <div className="relative mb-4 h-16 w-20" aria-hidden="true">
      <div className="absolute left-0 top-1 h-10 w-14 rounded-xl rounded-bl-sm bg-slate-100" />
      <div className="absolute bottom-0 right-0 h-10 w-14 rounded-xl rounded-br-sm bg-brand-100" />
    </div>
  );
}

function RowSkeleton() {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="skeleton h-11 w-11 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="skeleton h-3.5 w-1/2" />
        <div className="skeleton h-3 w-4/5" />
      </div>
    </div>
  );
}

function EmptyState({ filter, search }: { filter: InboxFilter; search: string }) {
  const query = search.trim();

  let title = "No conversations yet";
  let hint: React.ReactNode = (
    <>
      Customer chats will show up here. Send a test message with{" "}
      <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
        npx tsx scripts/simulate.ts --once
      </code>
    </>
  );

  if (query) {
    title = "No matches";
    hint = <>Nothing found for &ldquo;{query}&rdquo;. Try a name or phone number.</>;
  } else if (filter === "unread") {
    title = "You're all caught up";
    hint = "No unread conversations right now.";
  } else if (filter === "resolved") {
    title = "Nothing resolved yet";
    hint = "Resolved conversations will be listed here.";
  }

  return (
    <div className="flex flex-col items-center px-8 py-16 text-center animate-fade-up">
      <InboxIllustration />
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{hint}</p>
    </div>
  );
}

function ConversationRow({
  conversation,
  selected,
  onSelect,
}: {
  conversation: ConversationDTO;
  selected: boolean;
  onSelect: (conversation: ConversationDTO) => void;
}) {
  const name = getDisplayName(conversation.customerName, conversation.customerPhone);
  const unread = conversation.unreadCount > 0;
  const showPending = conversation.status === "pending";
  const showClosed = !conversation.isWindowOpen;

  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(conversation)}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "relative flex w-full items-center gap-3 px-4 py-3 text-left transition-colors focus-visible:ring-inset focus-visible:ring-offset-0",
          selected ? "bg-brand-50" : "hover:bg-slate-50"
        )}
      >
        {selected && <span className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-brand-gradient" />}

        <Avatar name={name} seed={conversation.waId} />

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={cn("truncate text-sm", unread ? "font-semibold text-slate-900" : "font-medium text-slate-800")}
            >
              {name}
            </span>
            <span className={cn("shrink-0 text-xs", unread ? "font-semibold text-brand-700" : "text-slate-400")}>
              {formatListTimestamp(conversation.lastMessageAt)}
            </span>
          </div>

          <div className="mt-0.5 flex items-center justify-between gap-2">
            <p className={cn("truncate text-sm", unread ? "text-slate-700" : "text-slate-500")}>
              {conversation.lastMessageText || "No messages yet"}
            </p>
            {unread && (
              <span
                className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-brand-gradient px-1.5 text-[11px] font-semibold text-white shadow-sm animate-pop-in"
                aria-label={`${conversation.unreadCount} unread`}
              >
                {formatUnread(conversation.unreadCount)}
              </span>
            )}
          </div>

          {(showPending || showClosed) && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {showPending && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700">
                  Pending
                </span>
              )}
              {showClosed && (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Window closed
                </span>
              )}
            </div>
          )}
        </div>
      </button>
    </li>
  );
}

interface ConversationListProps {
  conversations: ConversationDTO[];
  selectedId: string | null;
  loading: boolean;
  error: string | null;
  filter: InboxFilter;
  search: string;
  onFilterChange: (filter: InboxFilter) => void;
  onSearchChange: (value: string) => void;
  onSelect: (conversation: ConversationDTO) => void;
  onRetry: () => void;
  onNewChat: () => void;
}

export default function ConversationList({
  conversations,
  selectedId,
  loading,
  error,
  filter,
  search,
  onFilterChange,
  onSearchChange,
  onSelect,
  onRetry,
  onNewChat,
}: ConversationListProps) {
  const totalUnread = conversations.reduce((sum, conversation) => sum + conversation.unreadCount, 0);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-slate-100 px-4 pb-3 pt-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">Inbox</h2>
          <div className="flex items-center gap-2">
            {totalUnread > 0 && !loading && (
              <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 animate-pop-in">
                {formatUnread(totalUnread)} unread
              </span>
            )}
            <button
              type="button"
              onClick={onNewChat}
              className="rounded-xl bg-brand-gradient px-3 py-1.5 text-sm font-semibold text-white shadow-glow transition hover:brightness-110 active:scale-95"
            >
              + New Chat
            </button>
          </div>
        </div>

        <div className="relative mt-3">
          <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-slate-400">
            <SearchIcon />
          </span>
          <input
            type="search"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search name or number"
            aria-label="Search conversations"
            className="block w-full rounded-xl border border-transparent bg-slate-100 py-2.5 pl-10 pr-9 text-sm text-slate-900 transition placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-brand-500/15 focus-visible:ring-offset-0 [&::-webkit-search-cancel-button]:hidden"
          />
          {search !== "" && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="absolute inset-y-0 right-2 my-auto flex h-6 w-6 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-200 hover:text-slate-600"
              aria-label="Clear search"
            >
              <CloseIcon />
            </button>
          )}
        </div>

        <div role="tablist" aria-label="Inbox filter" className="mt-3 flex gap-1 rounded-xl bg-slate-100 p-1">
          {FILTERS.map((item) => {
            const active = item.id === filter;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onFilterChange(item.id)}
                className={cn(
                  "flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition focus-visible:ring-offset-0",
                  active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 animate-pop-in"
        >
          <span className="min-w-0">{error}</span>
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 shadow-sm transition hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      )}

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <div aria-busy="true" aria-label="Loading conversations">
            {Array.from({ length: 7 }, (_, index) => (
              <RowSkeleton key={index} />
            ))}
          </div>
        ) : conversations.length === 0 ? (
          error ? null : <EmptyState filter={filter} search={search} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {conversations.map((conversation) => (
              <ConversationRow
                key={conversation.id}
                conversation={conversation}
                selected={conversation.id === selectedId}
                onSelect={onSelect}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}