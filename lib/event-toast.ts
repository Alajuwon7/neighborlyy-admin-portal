"use client";

import { toast } from "sonner";
import { parseEventFailure, type EventFailure } from "@/lib/event-errors";

/**
 * Show an event failure as a toast: what failed and what to do. The internal
 * code is logged to the console for support, never shown to the PM. Accepts a
 * structured failure or a server action's `{ error }` string.
 */
export function toastEventFailure(failure: EventFailure | string) {
  const f = typeof failure === "string" ? parseEventFailure(failure) : failure;
  if (f.code) console.warn(`[${f.code}] ${f.title}`);
  toast.error(f.title, {
    description: f.detail || undefined,
    duration: 12000,
    // Top-left with a close button: the app's toasts sit top-right, which is
    // exactly where the open dialog's X is, and these stay up for 12s.
    position: "top-left",
    closeButton: true,
  });
}
