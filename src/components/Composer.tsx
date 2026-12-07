"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { ConversationDTO, MessageDTO } from "@/types/api";
import { isApiClientError, isUnauthorizedError, sendMessage } from "@/lib/apiClient";
import { cn, formatWindowRemaining } from "@/lib/format";

const MAX_LENGTH = 4096;
const COUNTER_THRESHOLD = 3500;
const MAX_TEXTAREA_HEIGHT = 160;

const QUICK_REPLIES = [
  "Thanks for reaching out! 👋",
  "Let me check that for you.",
  "Is there anything else I can help with?",
] as const;

/** Unsent text per conversation, so switching chats does not lose a draft. */
const drafts = new Map<string, string>();

function useNow(intervalMs: number): Date {
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 2 11 13" />
      <path d="M22 2 15 22l-4-9-9-4 20-7Z" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2.5" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg className="h-[18px] w-[18px] animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4Z" />
    </svg>
  );
}

interface ComposerProps {
  conversation: ConversationDTO;
  /** Called with the saved message after a successful send. */
  onSent: (message: MessageDTO) => void;
  onSessionExpired: () => void;
  /** Called when the server says the 24h window has closed, so the UI can refresh the conversation. */
  onWindowClosed: () => void;
  /** Opens the template dialog to re-engage a customer whose 24h window has closed. */
  onSendTemplate: () => void;
}

export default function Composer({
  conversation,
  onSent,
  onSessionExpired,
  onWindowClosed,
  onSendTemplate,
}: ComposerProps) {
  const conversationId = conversation.id;

  const [text, setText] = useState<string>(() => drafts.get(conversationId) ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const sendingRef = useRef(false);

  const now = useNow(30_000);
  const windowOpen = formatWindowRemaining(conversation.windowExpiresAt, now).open;

  // Grow with the content, up to a cap.
  useLayoutEffect(() => {
    const element = textareaRef.current;
    if (!element) {
      return;
    }
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`;
  }, [text, windowOpen]);

  // Focus on desktop only, so phones do not pop the keyboard just by opening a chat.
  useEffect(() => {
    if (windowOpen && window.matchMedia("(min-width: 768px)").matches) {
      textareaRef.current?.focus();
    }
  }, [windowOpen]);

  const updateText = useCallback(
    (value: string): void => {
      setText(value);
      if (value === "") {
        drafts.delete(conversationId);
      } else {
        drafts.set(conversationId, value);
      }
      setError((current) => (current === null ? current : null));
    },
    [conversationId]
  );

  const submit = useCallback(async (): Promise<void> => {
    const body = text.trim();
    if (body === "" || sendingRef.current || !windowOpen) {
      return;
    }

    sendingRef.current = true;
    setSending(true);
    setError(null);

    try {
      const message = await sendMessage({ conversationId, text: body });
      drafts.delete(conversationId);
      setText("");
      onSent(message);
    } catch (caught) {
      if (isUnauthorizedError(caught)) {
        onSessionExpired();
        return;
      }
      if (isApiClientError(caught) && caught.code === "WINDOW_CLOSED") {
        onWindowClosed();
      }
      setError(isApiClientError(caught) ? caught.message : "Message could not be sent. Please try again.");
    } finally {
      sendingRef.current = false;
      setSending(false);
      textareaRef.current?.focus();
    }
  }, [text, windowOpen, conversationId, onSent, onSessionExpired, onWindowClosed]);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  }

  if (!windowOpen) {
    return (
      <div className="glass shrink-0 border-t border-slate-200/70 px-3 py-4 sm:px-4">
        <div className="mx-auto flex max-w-3xl items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-500">
            <LockIcon />
          </span>
          <div className="min-w-0 text-sm">
            <p className="font-semibold text-slate-700">24-hour window closed</p>
            <p className="mt-0.5 text-slate-500">
              WhatsApp only allows free-form replies within 24 hours of the customer&apos;s last message. You can reply
              again as soon as they write to you, or send a template to reopen the conversation.
            </p>
            <button
              type="button"
              onClick={onSendTemplate}
              className="mt-2.5 rounded-xl bg-brand-gradient px-3.5 py-1.5 text-sm font-semibold text-white shadow-glow transition hover:brightness-110 active:scale-95"
            >
              Send Template to Reopen
            </button>
          </div>
        </div>
      </div>
    );
  }

  const canSend = !sending && text.trim() !== "";
  const showCounter = text.length > COUNTER_THRESHOLD;

  return (
    <div className="glass shrink-0 border-t border-slate-200/70 px-3 pb-3 pt-2.5 sm:px-4">
      <div className="mx-auto max-w-3xl">
        {error && (
          <div
            role="alert"
            className="mb-2 flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm text-rose-700 animate-pop-in"
          >
            <span className="min-w-0">{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="shrink-0 text-xs font-semibold text-rose-700 underline-offset-2 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {text === "" && (
          <div className="mb-2 flex gap-2 overflow-x-auto pb-0.5 scroll-thin" aria-label="Quick replies">
            {QUICK_REPLIES.map((reply) => (
              <button
                key={reply}
                type="button"
                onClick={() => {
                  updateText(reply);
                  textareaRef.current?.focus();
                }}
                className="shrink-0 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
              >
                {reply}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm transition focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/15">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(event) => updateText(event.target.value)}
            onKeyDown={handleKeyDown}
            readOnly={sending}
            rows={1}
            maxLength={MAX_LENGTH}
            enterKeyHint="send"
            placeholder="Type a reply…"
            aria-label="Message"
            className="scroll-thin max-h-40 min-h-[40px] flex-1 resize-none bg-transparent px-3 py-2 text-[15px] leading-snug text-slate-900 placeholder:text-slate-400 focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!canSend}
            aria-label="Send message"
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white transition active:scale-95",
              canSend ? "bg-brand-gradient shadow-glow hover:brightness-110" : "cursor-not-allowed bg-slate-200 text-slate-400"
            )}
          >
            {sending ? <Spinner /> : <SendIcon />}
          </button>
        </div>

        <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-slate-400">
          <span className="hidden sm:inline">Enter to send · Shift+Enter for a new line</span>
          {showCounter && (
            <span className={cn("ml-auto tabular-nums", text.length >= MAX_LENGTH ? "font-semibold text-rose-600" : "")}>
              {text.length} / {MAX_LENGTH}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}