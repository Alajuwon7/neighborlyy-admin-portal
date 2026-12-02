import { test } from "node:test";
import assert from "node:assert/strict";
import {
  describeSaveError,
  describeThrownSubmitError,
  describeUploadError,
  formatBytes,
  formatEventFailure,
  parseEventFailure,
} from "../../lib/event-errors";
import {
  EVENT_DRAFT_MAX_AGE_MS,
  draftHasContent,
  parseDraft,
} from "../../lib/event-draft";

const online = { online: true, imageBytes: 0 };

test("thrown errors: offline wins over everything", () => {
  const f = describeThrownSubmitError(new Error("Failed to fetch"), {
    online: false,
    imageBytes: 0,
  });
  assert.equal(f.code, "EVT-OFFLINE");
});

test("thrown errors: body-size limit is reported with the image size", () => {
  const f = describeThrownSubmitError(new Error("Body exceeded 1 MB limit."), {
    online: true,
    imageBytes: 2146188,
  });
  assert.equal(f.code, "EVT-REQUEST-SIZE");
  assert.match(f.title, /2\.0 MB/);
});

test("thrown errors: dropped connection and server crash are told apart", () => {
  assert.equal(
    describeThrownSubmitError(new TypeError("Failed to fetch"), online).code,
    "EVT-NETWORK",
  );
  assert.equal(
    describeThrownSubmitError(new TypeError("Load failed"), online).code,
    "EVT-NETWORK",
  );
  assert.equal(
    describeThrownSubmitError(
      new Error("An unexpected response was received from the server."),
      online,
    ).code,
    "EVT-SERVER",
  );
  assert.equal(describeThrownSubmitError("weird", online).code, "EVT-UNKNOWN");
});

test("upload errors map storage status codes", () => {
  assert.equal(
    describeUploadError({ statusCode: "413", message: "Payload too large" })
      .code,
    "EVT-UPLOAD-SIZE",
  );
  assert.equal(
    describeUploadError({
      statusCode: "403",
      message: "new row violates row-level security policy",
    }).code,
    "EVT-UPLOAD-PERMISSION",
  );
  assert.equal(
    describeUploadError({ message: "Bucket not found" }).code,
    "EVT-UPLOAD-STORAGE",
  );
  assert.equal(
    describeUploadError({ message: "fetch failed" }).code,
    "EVT-UPLOAD-NETWORK",
  );
  assert.equal(describeUploadError({ message: "?" }).code, "EVT-UPLOAD");
});

test("save errors map Postgres codes and name the action", () => {
  const perm = describeSaveError({ code: "42501" }, "create");
  assert.equal(perm.code, "EVT-SAVE-PERMISSION");
  assert.match(perm.title, /wasn't created/);
  assert.match(
    describeSaveError({ code: "42501" }, "update").title,
    /wasn't saved/,
  );
  assert.equal(
    describeSaveError({ code: "22007" }, "create").code,
    "EVT-SAVE-DATE",
  );
  assert.equal(
    describeSaveError({ code: "23514" }, "create").code,
    "EVT-SAVE-INVALID",
  );
  assert.equal(describeSaveError({ code: "XX000" }, "create").code, "EVT-SAVE");
});

test("server-action strings round-trip into title, advice and code", () => {
  const failure = describeUploadError({ statusCode: "413" });
  const parsed = parseEventFailure(formatEventFailure(failure));
  assert.equal(parsed.title, failure.title);
  assert.equal(parsed.detail, failure.detail);
  assert.equal(parsed.code, "EVT-UPLOAD-SIZE");
});

test("sizes in the image-size message don't break the sentence split", () => {
  const parsed = parseEventFailure(
    "The image is 6.2 MB; the limit is 5.0 MB. Choose a smaller image. (EVT-IMAGE-SIZE)",
  );
  assert.equal(parsed.title, "The image is 6.2 MB; the limit is 5.0 MB.");
  assert.equal(parsed.detail, "Choose a smaller image.");
});

test("formatBytes", () => {
  assert.equal(formatBytes(2146188), "2.0 MB");
  assert.equal(formatBytes(552433), "539 KB");
});

test("drafts: hosted_by alone is not worth keeping", () => {
  assert.equal(draftHasContent({ hosted_by: "management" }), false);
  assert.equal(draftHasContent({ title: "  " }), false);
  assert.equal(draftHasContent({ title: "BBQ" }), true);
});

test("drafts: parse rejects corrupt, empty and stale drafts", () => {
  const now = 1_000_000_000_000;
  const good = JSON.stringify({
    values: { title: "BBQ", bogus: "x" },
    savedAt: now - 1000,
  });
  assert.deepEqual(parseDraft(good, now), {
    values: { title: "BBQ" },
    savedAt: now - 1000,
  });
  assert.equal(parseDraft("{not json", now), null);
  assert.equal(parseDraft(null, now), null);
  assert.equal(
    parseDraft(JSON.stringify({ values: {}, savedAt: now }), now),
    null,
  );
  const stale = JSON.stringify({
    values: { title: "BBQ" },
    savedAt: now - EVENT_DRAFT_MAX_AGE_MS - 1,
  });
  assert.equal(parseDraft(stale, now), null);
});
