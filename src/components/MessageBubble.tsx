import type { MessageDTO, MessageStatus } from "@/types/api";
import { cn, formatMessageTime } from "@/lib/format";

/** Plain-English hints for the Meta error codes you are most likely to see. */
const ERROR_HINTS: Record<number, string> = {
  131031: "The WhatsApp Business account is locked or not yet verified with Meta.",
  131047: "The 24-hour window has closed. Send an approved template message instead.",
  131026: "The message could not be delivered. The customer may be unreachable or not on WhatsApp.",
};

const STATUS_LABELS: Record<MessageStatus, string> = {
  pending: "Sending",
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
  failed: "Failed",
};

function StatusTicks({ status }: { status: MessageStatus }) {
  const label = STATUS_LABELS[status];

  if (status === "pending") {
    return (
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-white/70" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={label}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    );
  }

  if (status === "failed") {
    return (
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-rose-500" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={label}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v5M12 16.2v.1" />
      </svg>
    );
  }

  const double = status === "delivered" || status === "read";
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("h-3.5 w-4", status === "read" ? "text-sky-300" : "text-white/70")}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label={label}
    >
      {double ? (
        <>
          <path d="M2 12.5 6.5 17 16 7.5" />
          <path d="M11.5 15.5 13 17 22.5 7.5" />
        </>
      ) : (
        <path d="M5 12.5 9.5 17 19 7.5" />
      )}
    </svg>
  );
}

function ImageTile({ outbound }: { outbound: boolean }) {
  return (
    <div
      className={cn(
        "mb-1.5 flex h-36 w-52 max-w-full flex-col items-center justify-center gap-1.5 rounded-xl text-xs font-medium",
        outbound ? "bg-white/15 text-white/80" : "bg-slate-100 text-slate-500"
      )}
    >
      <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <circle cx="9" cy="10" r="1.6" />
        <path d="m4 18 5.5-5.5L14 17l2.5-2.5L20 18" />
      </svg>
      Photo
    </div>
  );
}

interface MessageBubbleProps {
  message: MessageDTO;
  /** First bubble of a run from the same sender: gets the speech-tail corner and more spacing. */
  firstInGroup: boolean;
  /** Plays a short pop-in animation for messages that just arrived. */
  isNew?: boolean;
}

export default function MessageBubble({ message, firstInGroup, isNew = false }: MessageBubbleProps) {
  const outbound = message.direction === "outbound";
  const failed = message.status === "failed";
  const isImage = message.type === "image";
  const showBody = message.body !== "" && !(isImage && message.body === "[Image]");
  const hint = message.errorCode !== null ? ERROR_HINTS[message.errorCode] : undefined;

  return (
    <div
      className={cn(
        "flex",
        outbound ? "justify-end" : "justify-start",
        firstInGroup ? "mt-3" : "mt-0.5",
        isNew && "animate-pop-in"
      )}
    >
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-3.5 pb-1.5 pt-2 text-[15px] leading-snug shadow-soft sm:max-w-[70%]",
          firstInGroup && (outbound ? "rounded-tr-md" : "rounded-tl-md"),
          failed
            ? "border border-rose-200 bg-rose-50 text-slate-800"
            : outbound
              ? "bg-gradient-to-br from-brand-600 to-brand-700 text-white"
              : "border border-slate-100 bg-white text-slate-800"
        )}
      >
        {message.type === "template" && (
          <p
            className={cn(
              "mb-1 text-[10px] font-semibold uppercase tracking-wider",
              outbound && !failed ? "text-white/70" : "text-slate-400"
            )}
          >
            Template
          </p>
        )}

        {isImage && <ImageTile outbound={outbound && !failed} />}

        {showBody && <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{message.body}</p>}

        {failed && (
          <div className="mt-1.5 space-y-0.5 border-t border-rose-200/80 pt-1.5 text-xs">
            <p className="font-semibold text-rose-700">
              Not delivered{message.errorCode !== null ? ` · error ${message.errorCode}` : ""}
            </p>
            {(hint || message.errorMessage) && <p className="text-rose-600">{hint ?? message.errorMessage}</p>}
          </div>
        )}

        <div
          className={cn(
            "mt-1 flex items-center justify-end gap-1 text-[11px]",
            outbound && !failed ? "text-white/70" : "text-slate-400"
          )}
        >
          <time dateTime={message.timestamp}>{formatMessageTime(message.timestamp)}</time>
          {outbound && <StatusTicks status={message.status} />}
        </div>
      </div>
    </div>
  );
}