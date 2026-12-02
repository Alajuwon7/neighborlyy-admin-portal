// Turns event create/edit/delete failures into messages that say which step
// failed and what to do about it, in plain words.
//
// Each failure also carries a short code (e.g. "EVT-UPLOAD-SIZE"). The code is
// never shown to PMs: it goes to the browser console and server logs so a
// reported problem can be matched to its log line. Server actions append it to
// their `{ error }` string and the client strips it off before showing a toast.
//
// Never pass raw error.message through to the PM: these map known causes to
// plain words and fall back to the step name.

export type EventErrorCode =
  | "EVT-AUTH"
  | "EVT-FIELDS"
  | "EVT-ATTENDEES"
  | "EVT-IMAGE-TYPE"
  | "EVT-IMAGE-SIZE"
  | "EVT-IMAGE-READ"
  | "EVT-UPLOAD-SIZE"
  | "EVT-UPLOAD-PERMISSION"
  | "EVT-UPLOAD-STORAGE"
  | "EVT-UPLOAD-NETWORK"
  | "EVT-UPLOAD"
  | "EVT-SAVE-PERMISSION"
  | "EVT-SAVE-DATE"
  | "EVT-SAVE-INVALID"
  | "EVT-SAVE-MISSING"
  | "EVT-SAVE"
  | "EVT-DELETE-PERMISSION"
  | "EVT-DELETE"
  | "EVT-REQUEST-SIZE"
  | "EVT-OFFLINE"
  | "EVT-NETWORK"
  | "EVT-SERVER"
  | "EVT-UNKNOWN";

export interface EventFailure {
  /** Short headline: what failed. */
  title: string;
  /** What to do next. */
  detail: string;
  code: EventErrorCode;
}

/** One string for server actions, which return `{ error: string }`. */
export function formatEventFailure(f: EventFailure): string {
  return `${f.title} ${f.detail} (${f.code})`;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// ---------------------------------------------------------------- server side

/** Supabase Storage upload error (StorageError-like). */
export function describeUploadError(err: {
  message?: string;
  statusCode?: string | number;
  status?: string | number;
}): EventFailure {
  const status = String(err.statusCode ?? err.status ?? "");
  const msg = (err.message ?? "").toLowerCase();

  if (
    status === "413" ||
    msg.includes("payload too large") ||
    msg.includes("exceeded the maximum")
  ) {
    return {
      title: "The image upload was rejected as too large.",
      detail: "Choose a smaller image, or save without one and add it later.",
      code: "EVT-UPLOAD-SIZE",
    };
  }
  if (
    status === "401" ||
    status === "403" ||
    msg.includes("row-level security") ||
    msg.includes("unauthorized")
  ) {
    return {
      title:
        "The image couldn't be stored: the portal isn't allowed to write to event storage.",
      detail:
        "This is a setup problem on our side, not your image. Save without the image for now and contact Miyora support.",
      code: "EVT-UPLOAD-PERMISSION",
    };
  }
  if (
    msg.includes("quota") ||
    msg.includes("bucket not found") ||
    msg.includes("storage")
  ) {
    return {
      title:
        "The image couldn't be stored: event image storage is unavailable.",
      detail: "Save without the image for now and contact Miyora support.",
      code: "EVT-UPLOAD-STORAGE",
    };
  }
  if (
    msg.includes("fetch failed") ||
    msg.includes("network") ||
    msg.includes("timeout") ||
    status.startsWith("5")
  ) {
    return {
      title: "The image upload timed out or lost its connection.",
      detail:
        "Press the button again. If it keeps failing, try a smaller image.",
      code: "EVT-UPLOAD-NETWORK",
    };
  }
  return {
    title: "The image upload failed.",
    detail:
      "Press the button again, or save without the image and add it later.",
    code: "EVT-UPLOAD",
  };
}

/** PostgREST error from inserting/updating the events row. */
export function describeSaveError(
  err: { code?: string; message?: string },
  action: "create" | "update",
): EventFailure {
  const verb = action === "create" ? "created" : "saved";
  switch (err.code) {
    case "42501":
      return {
        title: `The event wasn't ${verb}: your account isn't allowed to post events for this community.`,
        detail:
          "Check that you manage this community, or ask the account owner to add you.",
        code: "EVT-SAVE-PERMISSION",
      };
    case "22007":
    case "22008":
      return {
        title: `The event wasn't ${verb}: the date or time wasn't understood.`,
        detail: "Re-enter the date and start time, then try again.",
        code: "EVT-SAVE-DATE",
      };
    case "23514":
    case "22P02":
    case "22001":
      return {
        title: `The event wasn't ${verb}: one of the fields has a value the app doesn't accept.`,
        detail:
          "Check the title, max attendees and hosted-by fields, then try again.",
        code: "EVT-SAVE-INVALID",
      };
    case "PGRST116":
      return {
        title: `The event wasn't ${verb}: it no longer exists or you can't edit it.`,
        detail: "Refresh the page to see the current events.",
        code: "EVT-SAVE-MISSING",
      };
  }
  return {
    title: `The event wasn't ${verb} because the database rejected it.`,
    detail:
      "Press the button again. If it keeps failing, contact Miyora support.",
    code: "EVT-SAVE",
  };
}

// ---------------------------------------------------------------- client side

/**
 * A server action that throws (instead of returning `{ error }`) never reaches
 * our code: the body was too big, the network dropped, or the function
 * crashed. Work out which from what the browser can see.
 */
export function describeThrownSubmitError(
  err: unknown,
  ctx: { online: boolean; imageBytes: number },
): EventFailure {
  const msg = (
    err instanceof Error ? err.message : String(err ?? "")
  ).toLowerCase();

  if (!ctx.online) {
    return {
      title: "You're offline, so the event may not have been saved.",
      detail:
        "Reconnect and refresh the events list to check before pressing the button again. Your entries are still in the form.",
      code: "EVT-OFFLINE",
    };
  }
  if (
    msg.includes("body exceeded") ||
    msg.includes("413") ||
    msg.includes("too large")
  ) {
    return {
      title: `The request was too large for the server${ctx.imageBytes ? ` (image ${formatBytes(ctx.imageBytes)})` : ""}.`,
      detail: "Choose a smaller image, or a screenshot of it, and try again.",
      code: "EVT-REQUEST-SIZE",
    };
  }
  if (
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("load failed") ||
    msg.includes("network")
  ) {
    return {
      title: "The connection dropped before the server confirmed the save.",
      detail:
        "The event may or may not have been saved. Refresh the events list to check before pressing the button again.",
      code: "EVT-NETWORK",
    };
  }
  if (msg.includes("unexpected response") || msg.includes("server")) {
    return {
      title: ctx.imageBytes
        ? `The server rejected the request, most likely because of the image (${formatBytes(ctx.imageBytes)}).`
        : "The server hit an error before it could save the event.",
      detail: ctx.imageBytes
        ? "Try a smaller image, or save without it. If it keeps failing, contact Miyora support."
        : "Try again in a moment. If it keeps failing, contact Miyora support.",
      code: "EVT-SERVER",
    };
  }
  return {
    title: "Something unexpected stopped the event from saving.",
    detail: "Try again. If it keeps failing, contact Miyora support.",
    code: "EVT-UNKNOWN",
  };
}

/** Split a server action's formatted error back into title/detail/code for the toast. */
export function parseEventFailure(message: string): {
  title: string;
  detail?: string;
  code?: string;
} {
  const codeMatch = message.match(/\s*\((EVT-[A-Z-]+)\)\s*$/);
  const code = codeMatch?.[1];
  const body = codeMatch
    ? message.slice(0, codeMatch.index).trim()
    : message.trim();
  // Title is the first sentence; the rest is the advice.
  const split = body.match(/^(.+?[.!?])\s+([\s\S]+)$/);
  if (!split) return { title: body, code };
  return { title: split[1], detail: split[2], code };
}
