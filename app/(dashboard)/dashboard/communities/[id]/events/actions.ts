"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseEventHost } from "@/lib/event-host";
import { revalidatePath } from "next/cache";
import {
  describeSaveError,
  describeUploadError,
  formatBytes,
  formatEventFailure,
} from "@/lib/event-errors";

const SESSION_EXPIRED = formatEventFailure({
  title: "Your session has expired, so nothing was saved.",
  detail:
    "Sign in again in a new tab, then come back and press the button again.",
  code: "EVT-AUTH",
});
const MISSING_FIELDS = formatEventFailure({
  title: "The event needs a title and a start date.",
  detail: "Fill them in and try again.",
  code: "EVT-FIELDS",
});
const BAD_ATTENDEES = formatEventFailure({
  title: "Max attendees must be a whole number from 1 to 100,000.",
  detail: "Leave it empty for no limit.",
  code: "EVT-ATTENDEES",
});

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_ATTENDEES_LIMIT = 100_000;

// Empty -> null (no limit); otherwise a whole number from 1 to MAX_ATTENDEES_LIMIT.
function parseMaxAttendees(
  raw: FormDataEntryValue | null,
): number | null | "invalid" {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return null;
  if (!/^\d+$/.test(value)) return "invalid";
  const n = Number(value);
  return n >= 1 && n <= MAX_ATTENDEES_LIMIT ? n : "invalid";
}

const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

// Uploads an event image to the shared 'events' bucket via the service role.
// The bucket's RLS only allows mobile admins (profiles.role='admin') to insert,
// and portal PMs/team members have no such profiles row — so we authenticate +
// authorize in the action, then upload with the service role. Returns the
// public URL (events.image_url) or an error string.
async function uploadEventImage(
  file: File,
  userId: string,
): Promise<{ url: string } | { error: string }> {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return {
      error: formatEventFailure({
        title: `The image is a ${file.type || "unknown"} file, which events can't use.`,
        detail: "Choose a JPG, PNG or WebP image.",
        code: "EVT-IMAGE-TYPE",
      }),
    };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return {
      error: formatEventFailure({
        title: `The image is ${formatBytes(file.size)}; the limit is ${formatBytes(MAX_IMAGE_BYTES)}.`,
        detail: "Choose a smaller image.",
        code: "EVT-IMAGE-SIZE",
      }),
    };
  }
  const ext = EXT_BY_TYPE[file.type];
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const admin = createAdminClient();
  const { error } = await admin.storage
    .from("events")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) {
    const failure = describeUploadError(error);
    console.error(`[${failure.code}] Event image upload failed:`, error);
    return { error: formatEventFailure(failure) };
  }
  const { data } = admin.storage.from("events").getPublicUrl(path);
  return { url: data.publicUrl };
}

export async function createEvent(
  formData: FormData,
  communityCode: string,
  communityId: string,
) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: SESSION_EXPIRED };

  const title = formData.get("title") as string;
  const description = formData.get("description") as string;
  const location = formData.get("location") as string;
  const eventDate = formData.get("event_date") as string;

  if (!title || !eventDate) return { error: MISSING_FIELDS };

  const maxAttendees = parseMaxAttendees(formData.get("max_attendees"));
  if (maxAttendees === "invalid") {
    return { error: BAD_ATTENDEES };
  }

  let imageUrl: string | null = null;
  const image = formData.get("image");
  if (image instanceof File && image.size > 0) {
    const uploaded = await uploadEventImage(image, user.id);
    if ("error" in uploaded) return { error: uploaded.error };
    imageUrl = uploaded.url;
  }

  const { error } = await supabase.from("events").insert({
    community_code: communityCode,
    title,
    description: description || null,
    location: location || null,
    event_date: eventDate,
    image_url: imageUrl,
    max_attendees: maxAttendees,
    // Portal posts default to management; the PM can mark resident-run events.
    hosted_by: parseEventHost(formData.get("hosted_by")) ?? "management",
  });

  if (error) {
    const failure = describeSaveError(error, "create");
    console.error(`[${failure.code}] Failed to create event:`, error);
    return { error: formatEventFailure(failure) };
  }

  revalidatePath(`/dashboard/communities/${communityId}/events`);
  return { success: true };
}

export async function updateEvent(
  eventId: string,
  formData: FormData,
  communityId: string,
) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: SESSION_EXPIRED };

  const title = formData.get("title") as string;
  const description = formData.get("description") as string;
  const location = formData.get("location") as string;
  const eventDate = formData.get("event_date") as string;
  const maxAttendees = parseMaxAttendees(formData.get("max_attendees"));

  if (!title || !eventDate) return { error: MISSING_FIELDS };
  if (maxAttendees === "invalid") {
    return { error: BAD_ATTENDEES };
  }

  const updates: Record<string, unknown> = {
    title,
    description: description || null,
    location: location || null,
    event_date: eventDate,
    max_attendees: maxAttendees,
  };
  const hostedBy = parseEventHost(formData.get("hosted_by"));
  if (hostedBy) updates.hosted_by = hostedBy;

  // Image: a new file replaces it; the remove_image flag clears it; otherwise
  // leave image_url untouched.
  const image = formData.get("image");
  if (image instanceof File && image.size > 0) {
    const uploaded = await uploadEventImage(image, user.id);
    if ("error" in uploaded) return { error: uploaded.error };
    updates.image_url = uploaded.url;
  } else if (formData.get("remove_image") === "true") {
    updates.image_url = null;
  }

  const { error } = await supabase
    .from("events")
    .update(updates)
    .eq("id", eventId);

  if (error) {
    const failure = describeSaveError(error, "update");
    console.error(`[${failure.code}] Failed to update event:`, error);
    return { error: formatEventFailure(failure) };
  }

  revalidatePath(`/dashboard/communities/${communityId}/events`);
  return { success: true };
}

export async function deleteEvent(eventId: string, communityId: string) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return {
      error: formatEventFailure({
        title: "Your session has expired, so the event wasn't deleted.",
        detail: "Sign in again in a new tab, then try again.",
        code: "EVT-AUTH",
      }),
    };
  }

  const { error } = await supabase.from("events").delete().eq("id", eventId);

  if (error) {
    const permission = error.code === "42501";
    const code = permission ? "EVT-DELETE-PERMISSION" : "EVT-DELETE";
    console.error(`[${code}] Failed to delete event:`, error);
    return {
      error: formatEventFailure(
        permission
          ? {
              title:
                "The event wasn't deleted: your account isn't allowed to remove events here.",
              detail: "Check that you manage this community.",
              code,
            }
          : {
              title:
                "The event wasn't deleted because the database rejected it.",
              detail:
                "Refresh the page and try again. If it keeps failing, contact Miyora support.",
              code,
            },
      ),
    };
  }

  revalidatePath(`/dashboard/communities/${communityId}/events`);
  return { success: true };
}
