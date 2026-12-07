"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ConversationDTO, MessageDTO } from "@/types/api";
import { createConversation, isApiClientError, isUnauthorizedError } from "@/lib/apiClient";
import { cn } from "@/lib/format";

const TEMPLATE_NAME = "start_conversation";
const TEMPLATE_LANGUAGE = "en";
const MIN_PHONE_DIGITS = 10;
const MAX_PHONE_DIGITS = 15;

/** The Conversation schema defaults a missing name to "Unknown"; never prefill that as if it were a real name. */
function cleanInitialName(value: string): string {
  return value.trim().toLowerCase() === "unknown" ? "" : value;
}

interface NewChatModalProps {
  /** Prefill the phone (digits). Used when re-engaging an existing, expired conversation. */
  initialPhone?: string;
  /** Prefill the contact name. */
  initialName?: string;
  /** Lock the phone field (re-engage mode). */
  lockPhone?: boolean;
  onClose: () => void;
  onCreated: (conversation: ConversationDTO, message: MessageDTO) => void;
  onSessionExpired: () => void;
}

export default function NewChatModal({
  initialPhone = "",
  initialName = "",
  lockPhone = false,
  onClose,
  onCreated,
  onSessionExpired,
}: NewChatModalProps) {
  const [phone, setPhone] = useState(initialPhone);
  const [name, setName] = useState(() => cleanInitialName(initialName));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const phoneRef = useRef<HTMLInputElement>(null);

  const digits = phone.replace(/\D/g, "");
  const phoneValid = digits.length >= MIN_PHONE_DIGITS && digits.length <= MAX_PHONE_DIGITS;

  useEffect(() => {
    if (!lockPhone) {
      phoneRef.current?.focus();
    }
  }, [lockPhone]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape" && !submittingRef.current) {
        onClose();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!phoneValid || submittingRef.current) {
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const result = await createConversation({
        phone: digits,
        name: name.trim() || undefined,
        templateName: TEMPLATE_NAME,
        languageCode: TEMPLATE_LANGUAGE,
      });
      onCreated(result.conversation, result.message);
    } catch (caught) {
      if (isUnauthorizedError(caught)) {
        onSessionExpired();
        return;
      }
      setError(isApiClientError(caught) ? caught.message : "Could not start the chat. Please try again.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-chat-title"
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-soft animate-pop-in"
      >
        <h2 id="new-chat-title" className="text-lg font-semibold tracking-tight text-slate-900">
          {lockPhone ? "Re-engage with a template" : "New chat"}
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          WhatsApp only lets a business start a conversation with an approved template. The customer can reply freely
          once they respond.
        </p>

        <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-4">
          <div>
            <label htmlFor="new-chat-phone" className="block text-sm font-medium text-slate-700">
              Phone number
            </label>
            <input
              id="new-chat-phone"
              ref={phoneRef}
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              readOnly={lockPhone || submitting}
              placeholder="919544962733"
              autoComplete="off"
              className={cn(
                "mt-1.5 block w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15",
                lockPhone ? "bg-slate-50 text-slate-500" : "bg-white"
              )}
            />
            <p className="mt-1 text-xs text-slate-400">Include the country code, e.g. 91 for India.</p>
          </div>

          <div>
            <label htmlFor="new-chat-name" className="block text-sm font-medium text-slate-700">
              Contact name <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <input
              id="new-chat-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              readOnly={submitting}
              maxLength={100}
              placeholder="Used in the greeting"
              autoComplete="off"
              className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15"
            />
            <p className="mt-1 text-xs text-slate-400">
              The message starts with &ldquo;Hi {name.trim() || "there"},&rdquo;
            </p>
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700">Template</span>
            <div className="mt-1.5 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
              <span className="font-mono">{TEMPLATE_NAME}</span>
              <span className="text-xs text-slate-400">{TEMPLATE_LANGUAGE}</span>
            </div>
          </div>

          {error && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!phoneValid || submitting}
              className={cn(
                "rounded-xl px-4 py-2 text-sm font-semibold text-white transition",
                phoneValid && !submitting
                  ? "bg-brand-gradient shadow-glow hover:brightness-110"
                  : "cursor-not-allowed bg-slate-300"
              )}
            >
              {submitting ? "Sending…" : "Send template"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}