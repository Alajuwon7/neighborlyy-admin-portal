"use client";

import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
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
import {
  updateEvent,
  deleteEvent,
} from "@/app/(dashboard)/dashboard/communities/[id]/events/actions";
import { EventImageField } from "@/components/community/EventImageField";
import { HostedByField } from "@/components/community/HostedByField";
import type { EventHost } from "@/lib/event-host";
import {
  localInputsToIso,
  toLocalDateInput,
  toLocalTimeInput,
} from "@/lib/event-time";
import { prepareEventImage } from "@/lib/event-image";
import { describeThrownSubmitError } from "@/lib/event-errors";
import { toastEventFailure } from "@/lib/event-toast";
import { toast } from "sonner";

interface EventCardActionsProps {
  event: {
    id: string;
    title: string;
    description: string | null;
    location: string | null;
    event_date: string;
    max_attendees: number | null;
    image_url: string | null;
  };
  communityId: string;
  /** Current host (explicit or derived), to prefill the form. */
  host?: EventHost;
}

export function EventCardActions({
  event,
  communityId,
  host,
}: EventCardActionsProps) {
  const [deleting, setDeleting] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editLoading, setEditLoading] = useState(false);

  const handleDelete = async () => {
    if (
      !confirm(
        `Delete "${event.title}"? This will remove it from the resident app.`,
      )
    )
      return;
    setDeleting(true);
    try {
      const result = await deleteEvent(event.id, communityId);
      if (result.error) {
        toastEventFailure(result.error);
      } else {
        toast.success("Event deleted");
      }
    } catch (err) {
      const offline = typeof navigator !== "undefined" && !navigator.onLine;
      console.error("[EVT-DELETE] Failed to delete event:", err);
      toastEventFailure(
        offline
          ? {
              title: "You're offline, so the event may not have been deleted.",
              detail: "Reconnect and refresh the page to check.",
              code: "EVT-OFFLINE",
            }
          : {
              title: "The delete didn't get a reply from the server.",
              detail:
                "Refresh the page to check whether the event is gone before trying again.",
              code: "EVT-DELETE",
            },
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleEdit = async (e: React.FormEvent<HTMLFormElement>) => {
    // Plain submit (not <form action>) so a failed save keeps the edits in the form.
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setEditLoading(true);
    let imageBytes = 0;
    try {
      const startIso = localInputsToIso(
        formData.get("event_date") as string,
        formData.get("event_time_start") as string,
      );
      if (!startIso) {
        toastEventFailure({
          title: "The date or start time isn't a real date.",
          detail: "Pick the date and start time again.",
          code: "EVT-FIELDS",
        });
        return;
      }
      formData.set("event_date", startIso);
      formData.delete("event_time_start");

      const imageFailure = await prepareEventImage(formData);
      if (imageFailure) {
        toastEventFailure(imageFailure);
        return;
      }
      const image = formData.get("image");
      imageBytes = image instanceof File ? image.size : 0;

      const result = await updateEvent(event.id, formData, communityId);
      if (result.error) {
        toastEventFailure(result.error);
      } else {
        toast.success("Event updated");
        setEditOpen(false);
      }
    } catch (err) {
      const failure = describeThrownSubmitError(err, {
        online: typeof navigator === "undefined" ? true : navigator.onLine,
        imageBytes,
      });
      console.error(`[${failure.code}] Failed to update event:`, err);
      toastEventFailure(failure);
    } finally {
      setEditLoading(false);
    }
  };

  // Prefill in the PM's local time. (toISOString() would show UTC.)
  const eventDateLocal = event.event_date
    ? toLocalDateInput(event.event_date)
    : "";
  const eventTimeLocal = event.event_date
    ? toLocalTimeInput(event.event_date)
    : "";

  const inputStyle = {
    backgroundColor: "var(--nly-input-bg)",
    borderColor: "var(--nly-input-border)",
    color: "var(--nly-text-primary)",
  };

  return (
    <>
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => setEditOpen(true)}
          className="w-8 h-8 flex items-center justify-center rounded-lg border border-[var(--nly-border)] bg-[var(--nly-surface-hover)] text-[var(--nly-text-secondary)] transition-all hover:text-[var(--nly-brand)] hover:border-[var(--nly-border-hover)]"
          title="Edit event"
          aria-label={`Edit ${event.title}`}
        >
          <Pencil size={15} />
        </button>
        <button
          onClick={handleDelete}
          disabled={deleting}
          className="w-8 h-8 flex items-center justify-center rounded-lg border border-[var(--nly-border)] bg-[var(--nly-surface-hover)] text-[var(--nly-text-secondary)] transition-all hover:text-[var(--nly-error)] hover:border-[var(--nly-error)] hover:bg-[var(--nly-error-bg)] disabled:opacity-50"
          title="Delete event"
          aria-label={`Delete ${event.title}`}
        >
          <Trash2 size={15} />
        </button>
      </div>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent
          className="border sm:max-w-2xl max-h-[90vh] overflow-y-auto overflow-x-hidden [&>*]:min-w-0"
          style={{
            backgroundColor: "var(--nly-surface)",
            borderColor: "var(--nly-border)",
          }}
        >
          <DialogHeader>
            <DialogTitle style={{ color: "var(--nly-text-primary)" }}>
              Edit Event
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEdit} className="space-y-4 mt-2">
            <div className="space-y-2">
              <Label style={{ color: "var(--nly-text-secondary)" }}>
                Title
              </Label>
              <Input
                name="title"
                required
                defaultValue={event.title}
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
                defaultValue={event.description ?? ""}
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
                defaultValue={event.location ?? ""}
                className="border"
                style={inputStyle}
              />
            </div>
            <HostedByField defaultValue={host} />
            <EventImageField existingUrl={event.image_url} />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label style={{ color: "var(--nly-text-secondary)" }}>
                  Date
                </Label>
                <Input
                  name="event_date"
                  type="date"
                  required
                  defaultValue={eventDateLocal}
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
                  defaultValue={eventTimeLocal}
                  className="border"
                  style={inputStyle}
                />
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
                  placeholder="No limit"
                  defaultValue={event.max_attendees ?? ""}
                  className="border"
                  style={inputStyle}
                />
              </div>
            </div>
            <Button
              type="submit"
              disabled={editLoading}
              className="w-full text-white"
              style={{
                backgroundColor: "var(--nly-brand)",
                color: "var(--nly-brand-text)",
              }}
            >
              {editLoading ? "Saving..." : "Save Changes"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
