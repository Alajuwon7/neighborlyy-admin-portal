import { formatBytes, type EventFailure } from "@/lib/event-errors";

// Event images ride to the server inside a Server Action's FormData. That body
// is capped by next.config's serverActions.bodySizeLimit (4mb), and Vercel caps
// every function request at 4.5MB, so a phone photo or exported flyer
// (commonly 2-10MB) has to be shrunk in the browser first. Without this, a 2MB
// PNG was rejected before the action ran and the PM saw only a generic error.

/** Longest side after resizing. Matches what the resident app can usefully show. */
export const EVENT_IMAGE_MAX_DIMENSION = 1600;
/** Files at or under this size, and within the dimension cap, are sent untouched. */
export const EVENT_IMAGE_PASSTHROUGH_BYTES = 800 * 1024;
/** Must stay under next.config serverActions.bodySizeLimit, leaving room for the other fields. */
export const EVENT_IMAGE_MAX_UPLOAD_BYTES = 3.5 * 1024 * 1024;
const JPEG_QUALITY = 0.85;

/** Scale (w, h) so the longer side is at most `max`, never upscaling. */
export function fitWithin(width: number, height: number, max: number) {
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height };
  const scale = max / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function decode(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Resize + re-encode as JPEG. Returns the original file if it is already small enough. */
export async function shrinkEventImage(file: File): Promise<File> {
  const img = await decode(file);
  const { width, height } = fitWithin(
    img.naturalWidth,
    img.naturalHeight,
    EVENT_IMAGE_MAX_DIMENSION,
  );
  const fitsAlready =
    width === img.naturalWidth && file.size <= EVENT_IMAGE_PASSTHROUGH_BYTES;
  if (fitsAlready) return file;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  // JPEG has no alpha: paint white under transparent PNGs instead of black.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
  );
  if (!blob) return file;
  const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
  return new File([blob], name, { type: "image/jpeg" });
}

/**
 * Replace the form's "image" entry with a shrunk copy. Returns what went wrong
 * when the image still cannot fit in the request, otherwise null.
 */
export async function prepareEventImage(
  formData: FormData,
): Promise<EventFailure | null> {
  const image = formData.get("image");
  if (!(image instanceof File) || image.size === 0) return null;

  let prepared: File = image;
  let unreadable = false;
  try {
    prepared = await shrinkEventImage(image);
  } catch (err) {
    unreadable = true;
    console.error(
      "[EVT-IMAGE-READ] Event image resize failed; sending original:",
      err,
    );
  }
  if (prepared.size > EVENT_IMAGE_MAX_UPLOAD_BYTES) {
    return unreadable
      ? {
          title: `This browser couldn't open the image to shrink it, and at ${formatBytes(image.size)} it's too large to send as is.`,
          detail:
            "Re-save it as a JPG or PNG (or take a screenshot of it) and choose it again.",
          code: "EVT-IMAGE-READ",
        }
      : {
          title: `The image is still ${formatBytes(prepared.size)} after shrinking; the limit is ${formatBytes(EVENT_IMAGE_MAX_UPLOAD_BYTES)}.`,
          detail: "Choose a simpler or smaller image, or a screenshot of it.",
          code: "EVT-IMAGE-SIZE",
        };
  }
  formData.set("image", prepared);
  return null;
}
