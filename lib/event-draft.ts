// Draft of the "Create Event" form, kept in this browser's localStorage per
// community. Saved as the PM types; cleared when the event is created or the PM
// closes the dialog with its X button. Closing any other way (clicking outside,
// Esc, leaving the page) keeps it, and reopening the dialog restores it.
//
// The image is stored too (as a data URL, after the same shrinking the upload
// uses) when it fits; if the browser refuses the space, the text fields are
// still saved and the PM just re-picks the image.

export const EVENT_DRAFT_FIELDS = [
  "title",
  "description",
  "location",
  "hosted_by",
  "event_date",
  "event_time_start",
  "event_time_end",
  "max_attendees",
] as const;

export type EventDraftField = (typeof EVENT_DRAFT_FIELDS)[number];
export type EventDraftValues = Partial<Record<EventDraftField, string>>;

export interface EventDraft {
  values: EventDraftValues;
  savedAt: number;
}

export interface EventDraftImage {
  dataUrl: string;
  name: string;
  type: string;
}

/** Drafts older than this are dropped rather than restored. */
export const EVENT_DRAFT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

/** Fired on this window whenever a draft is saved or cleared (storage events only reach other tabs). */
export const EVENT_DRAFT_CHANGED = "miyora:event-draft-changed";

function notifyDraftChanged() {
  try {
    window.dispatchEvent(new Event(EVENT_DRAFT_CHANGED));
  } catch {
    // ignore (non-browser)
  }
}

/** useSyncExternalStore subscriber for draft changes in this tab and others. */
export function subscribeToDrafts(callback: () => void) {
  window.addEventListener(EVENT_DRAFT_CHANGED, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENT_DRAFT_CHANGED, callback);
    window.removeEventListener("storage", callback);
  };
}

const textKey = (communityId: string) => `miyora:event-draft:${communityId}`;
const imageKey = (communityId: string) =>
  `miyora:event-draft-image:${communityId}`;

/** True when the PM has entered anything worth keeping. hosted_by alone is a default, not input. */
export function draftHasContent(values: EventDraftValues): boolean {
  return EVENT_DRAFT_FIELDS.some(
    (f) => f !== "hosted_by" && (values[f] ?? "").trim() !== "",
  );
}

export function readDraftValues(form: HTMLFormElement): EventDraftValues {
  const data = new FormData(form);
  const values: EventDraftValues = {};
  for (const f of EVENT_DRAFT_FIELDS) {
    const v = data.get(f);
    if (typeof v === "string" && v !== "") values[f] = v;
  }
  return values;
}

/** Parse a stored draft; null when missing, corrupt, empty or too old. */
export function parseDraft(raw: string | null, now: number): EventDraft | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as EventDraft;
    if (
      !parsed ||
      typeof parsed.savedAt !== "number" ||
      typeof parsed.values !== "object"
    ) {
      return null;
    }
    if (now - parsed.savedAt > EVENT_DRAFT_MAX_AGE_MS) return null;
    const values: EventDraftValues = {};
    for (const f of EVENT_DRAFT_FIELDS) {
      const v = parsed.values[f];
      if (typeof v === "string") values[f] = v;
    }
    return draftHasContent(values) ? { values, savedAt: parsed.savedAt } : null;
  } catch {
    return null;
  }
}

export function loadDraft(communityId: string): EventDraft | null {
  try {
    const draft = parseDraft(
      localStorage.getItem(textKey(communityId)),
      Date.now(),
    );
    if (!draft) clearDraft(communityId);
    return draft;
  } catch {
    return null;
  }
}

/** Raw stored string, for change detection in useSyncExternalStore. */
export function draftSnapshot(communityId: string): string | null {
  try {
    return localStorage.getItem(textKey(communityId));
  } catch {
    return null;
  }
}

export function saveDraft(communityId: string, values: EventDraftValues) {
  try {
    if (!draftHasContent(values)) {
      localStorage.removeItem(textKey(communityId));
    } else {
      const draft: EventDraft = { values, savedAt: Date.now() };
      localStorage.setItem(textKey(communityId), JSON.stringify(draft));
    }
    notifyDraftChanged();
  } catch {
    // Storage full or blocked (private mode): drafts are best-effort.
  }
}

export function clearDraft(communityId: string) {
  try {
    localStorage.removeItem(textKey(communityId));
    localStorage.removeItem(imageKey(communityId));
    notifyDraftChanged();
  } catch {
    // ignore
  }
}

export function loadDraftImage(communityId: string): EventDraftImage | null {
  try {
    const raw = localStorage.getItem(imageKey(communityId));
    if (!raw) return null;
    const img = JSON.parse(raw) as EventDraftImage;
    return typeof img?.dataUrl === "string" ? img : null;
  } catch {
    return null;
  }
}

/** Returns false when the image couldn't be kept (too big for storage). */
export async function saveDraftImage(
  communityId: string,
  file: File | null,
): Promise<boolean> {
  try {
    if (!file) {
      localStorage.removeItem(imageKey(communityId));
      return true;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    const img: EventDraftImage = { dataUrl, name: file.name, type: file.type };
    localStorage.setItem(imageKey(communityId), JSON.stringify(img));
    return true;
  } catch {
    try {
      localStorage.removeItem(imageKey(communityId));
    } catch {
      // ignore
    }
    return false;
  }
}

export async function draftImageToFile(
  img: EventDraftImage,
): Promise<File | null> {
  try {
    const blob = await (await fetch(img.dataUrl)).blob();
    return new File([blob], img.name, { type: img.type || blob.type });
  } catch {
    return null;
  }
}
