"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import { createEvent } from "@/app/(dashboard)/dashboard/communities/[id]/events/actions";
import { EventImageField } from "@/components/community/EventImageField";
import { HostedByField } from "@/components/community/HostedByField";
import { localInputsToIso } from "@/lib/event-time";
import { prepareEventImage, shrinkEventImage } from "@/lib/event-image";
import { describeThrownSubmitError } from "@/lib/event-errors";
import { toastEventFailure } from "@/lib/event-toast";
import {
  clearDraft,
  draftImageToFile,
  draftSnapshot,
  parseDraft,
  loadDraft,
  loadDraftImage,
  readDraftValues,
  saveDraft,
  saveDraftImage,
  subscribeToDrafts,
  type EventDraftValues,
} from "@/lib/event-draft";
import type { EventHost } from "@/lib/event-host";
import { toast } from "sonner";

interface Restored {
  values: EventDraftValues;
  image: File | null;
  savedAt: number;
}

function savedAtLabel(savedAt: number) {
  return new Date(savedAt).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function EventFormDialog({
  communityCode,
  communityId,
}: {
  communityCode: string;
  communityId: string;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [restored, setRestored] = useState<Restored | null>(null);
  // Bumped to remount the form with fresh defaults (open, start over).
  const [formKey, setFormKey] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  // Whether a usable (non-expired) draft exists, for the button badge.
  // Hydration-safe: false on the server and first client render.
  const hasDraft = useSyncExternalStore(
    subscribeToDrafts,
    () => parseDraft(draftSnapshot(communityId), Date.now()) !== null,
    () => false,
  );

  async function openDialog() {
    const draft = loadDraft(communityId);
    let image: File | null = null;
    if (draft) {
      const stored = loadDraftImage(communityId);
      if (stored) image = await draftImageToFile(stored);
    }
    setRestored(
      draft ? { values: draft.values, image, savedAt: draft.savedAt } : null,
    );
    setFormKey((k) => k + 1);
    setOpen(true);
  }

  function handleOpenChange(
    next: boolean,
    details: { reason: string; event?: Event },
  ) {
    if (next) {
      void openDialog();
      return;
    }
    if (loading) return; // don't close mid-submit
    // Clicking a toast (e.g. to dismiss an error) isn't "leaving the form".
    const target = details.event?.target;
    if (
      details.reason === "outside-press" &&
      target instanceof Element &&
      target.closest("[data-sonner-toaster]")
    ) {
      return;
    }
    if (details.reason === "close-press") {
      // The X button means "throw this away".
      clearDraft(communityId);
    } else if (formRef.current) {
      // Clicked outside, pressed Esc, etc.: keep what they typed.
      const values = readDraftValues(formRef.current);
      saveDraft(communityId, values);
      if (loadDraft(communityId)) {
        toast("Draft saved", {
          description: "Press Create Event to pick up where you left off.",
        });
      }
    }
    setOpen(false);
  }

  function handleFormChange() {
    if (formRef.current)
      saveDraft(communityId, readDraftValues(formRef.current));
  }

  async function handleImageChange(file: File | null) {
    if (!file) {
      await saveDraftImage(communityId, null);
      return;
    }
    let small = file;
    try {
      small = await shrinkEventImage(file);
    } catch {
      // Keep the original if it can't be shrunk; saveDraftImage copes with size.
    }
    await saveDraftImage(communityId, small);
  }

  function startOver() {
    clearDraft(communityId);
    setRestored(null);
    setFormKey((k) => k + 1);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    // Plain submit (not <form action>) so a failed attempt keeps the fields filled in.
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setLoading(true);
    let imageBytes = 0;
    try {
      const date = formData.get("event_date") as string;
      const timeStart = formData.get("event_time_start") as string;
      const timeEnd = formData.get("event_time_end") as string;

      const startIso = localInputsToIso(date, timeStart);
      if (!startIso) {
        toastEventFailure({
          title: "The date or start time isn't a real date.",
          detail: "Pick the date and start time again.",
          code: "EVT-FIELDS",
        });
        return;
      }
      formData.set("event_date", startIso);

      if (timeEnd) {
        const endLocal = new Date(`${date}T${timeEnd}`);
        const startMs = new Date(startIso).getTime();
        if (endLocal.getTime() === startMs) {
          toastEventFailure({
            title: "The end time is the same as the start time.",
            detail:
              "Change the end time, or clear it if the event has no set end.",
            code: "EVT-FIELDS",
          });
          return;
        }
        // An end time earlier than the start means the event runs past midnight.
        if (endLocal.getTime() < startMs)
          endLocal.setDate(endLocal.getDate() + 1);
        const endFormatted = endLocal.toLocaleString("en-US", {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
        const existing = ((formData.get("description") as string) || "").trim();
        formData.set("description", `${existing}\n\nEnds at: ${endFormatted}`);
      }

      const imageFailure = await prepareEventImage(formData);
      if (imageFailure) {
        toastEventFailure(imageFailure);
        return;
      }
      const image = formData.get("image");
      imageBytes = image instanceof File ? image.size : 0;

      const result = await createEvent(formData, communityCode, communityId);
      if (result.error) {
        toastEventFailure(result.error);
      } else {
        clearDraft(communityId);
        toast.success("Event created — visible to residents in the app");
        setRestored(null);
        setOpen(false);
      }
    } catch (err) {
      const failure = describeThrownSubmitError(err, {
        online: typeof navigator === "undefined" ? true : navigator.onLine,
        imageBytes,
      });
      console.error(`[${failure.code}] Failed to create event:`, err);
      toastEventFailure(failure);
    } finally {
      setLoading(false);
    }
  }

  const inputStyle = {
    backgroundColor: "var(--nly-input-bg)",
    borderColor: "var(--nly-input-border)",
    color: "var(--nly-text-primary)",
  };
  const v = restored?.values ?? {};

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <button
        type="button"
        onClick={() => void openDialog()}
        className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-white transition-opacity hover:opacity-90"
        style={{
          backgroundColor: "var(--nly-brand)",
          color: "var(--nly-brand-text)",
        }}
      >
        <Plus size={16} />
        Create Event
        {hasDraft && (
          <span
            className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
            style={{ backgroundColor: "rgba(11, 15, 26, 0.18)" }}
          >
            Draft
          </span>
        )}
      </button>
      <DialogContent
        className="border sm:max-w-2xl max-h-[90vh] overflow-y-auto overflow-x-hidden [&>*]:min-w-0"
        style={{
          backgroundColor: "var(--nly-surface)",
          borderColor: "var(--nly-border)",
        }}
      >
        <DialogHeader>
          <DialogTitle style={{ color: "var(--nly-text-primary)" }}>
            Create Event
          </DialogTitle>
        </DialogHeader>
        {restored ? (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
            style={{
              backgroundColor: "var(--nly-warning-bg)",
              color: "var(--nly-text-secondary)",
            }}
          >
            <span>
              Picked up your draft from {savedAtLabel(restored.savedAt)}.
            </span>
            <button
              type="button"
              onClick={startOver}
              className="font-medium underline underline-offset-2"
              style={{ color: "var(--nly-text-primary)" }}
            >
              Start over
            </button>
          </div>
        ) : (
          <p className="text-xs" style={{ color: "var(--nly-text-tertiary)" }}>
            This event will appear in the resident mobile app. If you click
            away, your entries are kept as a draft; the X discards them.
          </p>
        )}
        <form
          key={formKey}
          ref={formRef}
          onSubmit={handleSubmit}
          onChange={handleFormChange}
          className="space-y-4 mt-2"
        >
          <div className="space-y-2">
            <Label style={{ color: "var(--nly-text-secondary)" }}>Title</Label>
            <Input
              name="title"
              required
              defaultValue={v.title}
              placeholder="Community BBQ"
              className="border"
              style={inputStyle}
            />
          </div>
          <div className="space-y-2">
            <Label style={{ color: "var(--nly-text-secondary)" }}>
              Description
            </Label>
            <Textarea
              name="description"
              defaultValue={v.description}
              placeholder="Event details..."
              className="border min-h-[120px] max-h-[40vh] break-words [overflow-wrap:anywhere]"
              style={inputStyle}
            />
          </div>
          <div className="space-y-2">
            <Label style={{ color: "var(--nly-text-secondary)" }}>
              Location
            </Label>
            <Input
              name="location"
              defaultValue={v.location}
              placeholder="Community Center"
              className="border"
              style={inputStyle}
            />
          </div>
          <HostedByField
            defaultValue={
              v.hosted_by === "resident"
                ? "resident"
                : ("management" as EventHost)
            }
          />
          <EventImageField
            initialFile={restored?.image}
            onFileChange={handleImageChange}
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label style={{ color: "var(--nly-text-secondary)" }}>Date</Label>
              <Input
                name="event_date"
                type="date"
                required
                defaultValue={v.event_date}
                className="border"
                style={inputStyle}
              />
            </div>
            <div className="space-y-2">
              <Label style={{ color: "var(--nly-text-secondary)" }}>
                Start Time
              </Label>
              <Input
                name="event_time_start"
                type="time"
                required
                defaultValue={v.event_time_start}
                className="border"
                style={inputStyle}
              />
            </div>
            <div className="space-y-2">
              <Label style={{ color: "var(--nly-text-secondary)" }}>
                End Time{" "}
                <span style={{ color: "var(--nly-text-tertiary)" }}>
                  (optional)
                </span>
              </Label>
              <Input
                name="event_time_end"
                type="time"
                defaultValue={v.event_time_end}
                className="border"
                style={inputStyle}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label style={{ color: "var(--nly-text-secondary)" }}>
              Max Attendees{" "}
              <span style={{ color: "var(--nly-text-tertiary)" }}>
                (optional)
              </span>
            </Label>
            <Input
              name="max_attendees"
              type="number"
              min="1"
              max="100000"
              step="1"
              defaultValue={v.max_attendees}
              placeholder="No limit"
              className="border sm:max-w-[200px]"
              style={inputStyle}
            />
          </div>
          <Button
            type="submit"
            disabled={loading}
            className="w-full text-white"
            style={{
              backgroundColor: "var(--nly-brand)",
              color: "var(--nly-brand-text)",
            }}
          >
            {loading ? "Creating..." : "Create Event"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
