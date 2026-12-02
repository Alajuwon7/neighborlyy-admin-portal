"use client";

import { useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
// Raw pick limit. Large photos are shrunk before upload (lib/event-image.ts).
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

// Image picker for the event create/edit forms. Renders a native file input
// named "image" (so it rides along in the form's FormData) plus a preview and
// remove control. On edit, pass the current image_url as existingUrl; clearing
// it sets a hidden remove_image=true that updateEvent honors. A restored draft
// passes its image as initialFile; onFileChange reports picks and removals.
export function EventImageField({
  existingUrl,
  initialFile,
  onFileChange,
}: {
  existingUrl?: string | null;
  initialFile?: File | null;
  onFileChange?: (file: File | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  // The restored draft image goes into the input once; after that the PM's own
  // picks and removals win (a re-run ref callback must not put it back).
  const attachedInitial = useRef(false);
  const [preview, setPreview] = useState<string | null>(() =>
    initialFile ? URL.createObjectURL(initialFile) : null,
  );

  // Put a restored draft image back into the file input so it submits with the form.
  const attachInitialFile = (el: HTMLInputElement | null) => {
    inputRef.current = el;
    if (!el || !initialFile || attachedInitial.current) return;
    attachedInitial.current = true;
    try {
      const dt = new DataTransfer();
      dt.items.add(initialFile);
      el.files = dt.files;
    } catch {
      // Very old browsers: the preview shows but the PM has to re-pick it.
    }
  };
  const [removed, setRemoved] = useState(false);

  const shownUrl = preview ?? (removed ? null : (existingUrl ?? null));

  function handleSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      toast.error(
        `That's a ${file.type || "unknown"} file, which events can't use.`,
        {
          description:
            "Choose a JPG, PNG or WebP image.",
        },
      );
      e.target.value = "";
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error(
        `That image is ${(file.size / (1024 * 1024)).toFixed(1)} MB; the limit is 20 MB.`,
        {
          description: "Choose a smaller image.",
        },
      );
      e.target.value = "";
      return;
    }
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(file));
    setRemoved(false);
    onFileChange?.(file);
  }

  function handleRemove() {
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    if (inputRef.current) inputRef.current.value = "";
    setRemoved(true);
    onFileChange?.(null);
  }

  return (
    <div className="space-y-2">
      <Label style={{ color: "var(--nly-text-secondary)" }}>
        Event image{" "}
        <span style={{ color: "var(--nly-text-tertiary)" }}>(optional)</span>
      </Label>

      <input
        ref={attachInitialFile}
        type="file"
        name="image"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleSelect}
        className="hidden"
      />
      <input
        type="hidden"
        name="remove_image"
        value={removed ? "true" : "false"}
      />

      {shownUrl ? (
        <div className="relative w-full">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={shownUrl}
            alt="Event"
            className="w-full max-h-40 object-cover rounded-xl border"
            style={{ borderColor: "var(--nly-border)" }}
          />
          <button
            type="button"
            onClick={handleRemove}
            aria-label="Remove image"
            className="absolute top-2 right-2 w-7 h-7 flex items-center justify-center rounded-full text-white transition-opacity hover:opacity-90"
            style={{ backgroundColor: "rgba(0,0,0,0.6)" }}
          >
            <X size={15} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 h-20 rounded-xl border border-dashed text-sm transition-opacity hover:opacity-80"
          style={{
            borderColor: "var(--nly-border)",
            color: "var(--nly-text-tertiary)",
          }}
        >
          <ImagePlus size={16} />
          Add an image
        </button>
      )}
    </div>
  );
}
