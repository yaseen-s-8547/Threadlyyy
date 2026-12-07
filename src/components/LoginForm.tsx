"use client";

import { useState, type FormEvent } from "react";
import type { AgentDTO } from "@/types/api";
import { isApiClientError, login } from "@/lib/apiClient";
import { cn } from "@/lib/format";

interface LoginFormProps {
  onSuccess: (agent: AgentDTO) => void;
}

const SHOW_DEMO_HINT = process.env.NODE_ENV !== "production";
const DEMO_EMAIL = "agent@threadly.local";
const DEMO_PASSWORD = "threadly123";

const FEATURES = [
  { title: "One calm inbox", text: "Every WhatsApp conversation, sorted by what needs you most." },
  { title: "24-hour window tracking", text: "Know exactly when free-form replies are still allowed." },
  { title: "Delivery you can trust", text: "Sent, delivered and read ticks update as they happen." },
] as const;

const inputClass =
  "block w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 shadow-sm transition placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15 focus:ring-offset-0";

/** Threadly glyph: a chat bubble with a "T" stitched inside. */
function ThreadlyGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
      <path d="M8.5 9h7M12 9v6.5" />
    </svg>
  );
}

/** Threadly logo mark: the glyph on the brand gradient. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-gradient text-white shadow-glow",
        className
      )}
      aria-hidden="true"
    >
      <ThreadlyGlyph className="h-5 w-5" />
    </span>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {off ? (
        <>
          <path d="M3 3l18 18" />
          <path d="M10.6 10.6a3 3 0 0 0 4.2 4.2" />
          <path d="M9.9 5.2A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17.7 17.7 0 0 1-3.2 4.2M6.6 6.6C3.7 8.5 2 12 2 12s3.5 7 10 7c1.6 0 3-.4 4.3-1" />
        </>
      ) : (
        <>
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  );
}

function Spinner() {
  return (
    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4Z" />
    </svg>
  );
}

export default function LoginForm({ onSuccess }: LoginFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) {
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const agent = await login(email.trim(), password);
      onSuccess(agent);
    } catch (caught) {
      setError(isApiClientError(caught) ? caught.message : "Something went wrong. Please try again.");
      setSubmitting(false);
    }
  }

  function fillDemo(): void {
    setEmail(DEMO_EMAIL);
    setPassword(DEMO_PASSWORD);
    setError(null);
  }

  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      {/* Hero panel (desktop only) */}
      <section className="relative hidden overflow-hidden bg-brand-gradient p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-white/15 blur-3xl animate-float-slow" />
        <div
          className="pointer-events-none absolute -bottom-32 right-0 h-96 w-96 rounded-full bg-accent-300/30 blur-3xl animate-float-slow"
          style={{ animationDelay: "-4s" }}
        />

        <div className="relative flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white/20 ring-1 ring-white/30 backdrop-blur">
            <ThreadlyGlyph className="h-5 w-5" />
          </span>
          <span className="text-xl font-semibold tracking-tight">Threadly</span>
        </div>

        <div className="relative max-w-lg">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight xl:text-5xl">
            Every customer chat,
            <br />
            one calm inbox.
          </h1>
          <p className="mt-4 text-lg text-white/80">
            Reply faster, never miss the 24-hour window, and keep your whole support team on the same page.
          </p>

          <ul className="mt-8 space-y-4">
            {FEATURES.map((feature) => (
              <li key={feature.title} className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/20 ring-1 ring-white/30">
                  <CheckIcon />
                </span>
                <span>
                  <span className="block font-medium">{feature.title}</span>
                  <span className="block text-sm text-white/75">{feature.text}</span>
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-10 max-w-sm space-y-3">
            <div className="w-fit max-w-[85%] rounded-2xl rounded-tl-md bg-white px-4 py-2.5 text-sm text-slate-700 shadow-lift animate-fade-up">
              Hi! Where is my order #48213?
            </div>
            <div
              className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-tr-md bg-slate-900/35 px-4 py-2.5 text-sm text-white ring-1 ring-white/20 backdrop-blur animate-fade-up"
              style={{ animationDelay: "0.25s" }}
            >
              Found it. It ships today 🚚
            </div>
          </div>
        </div>

        <p className="relative text-sm text-white/60">© Threadly. Built for WhatsApp Business support teams.</p>
      </section>

      {/* Form panel */}
      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md animate-fade-up">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <LogoMark />
            <span className="text-xl font-semibold tracking-tight text-slate-900">Threadly</span>
          </div>

          <h2 className="text-3xl font-semibold tracking-tight text-slate-900">Welcome back</h2>
          <p className="mt-2 text-slate-500">Sign in to your support inbox.</p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5" noValidate>
            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 animate-pop-in"
              >
                {error}
              </div>
            )}

            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700">
                Email
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                inputMode="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@company.com"
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-slate-700">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••"
                  className={cn(inputClass, "pr-12")}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute inset-y-0 right-0 flex items-center rounded-r-xl px-3.5 text-slate-400 transition hover:text-slate-600"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  <EyeIcon off={showPassword} />
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || email.trim() === "" || password === ""}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-gradient px-4 py-3 text-sm font-semibold text-white shadow-glow transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 disabled:shadow-none"
            >
              {submitting && <Spinner />}
              {submitting ? "Signing in…" : "Sign in"}
            </button>
          </form>

          {SHOW_DEMO_HINT && (
            <div className="mt-6 flex items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-white/60 px-4 py-3">
              <div className="min-w-0 text-xs text-slate-500">
                <p className="font-medium text-slate-700">Demo agent</p>
                <p className="truncate font-mono">{DEMO_EMAIL}</p>
              </div>
              <button
                type="button"
                onClick={fillDemo}
                className="shrink-0 rounded-lg bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 transition hover:bg-brand-100"
              >
                Use demo login
              </button>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}