import { test } from "node:test";
import assert from "node:assert/strict";
import { fitWithin } from "../../lib/event-image";

test("fitWithin caps the longer side and keeps aspect ratio", () => {
  assert.deepEqual(fitWithin(1024, 1536, 1600), { width: 1024, height: 1536 });
  assert.deepEqual(fitWithin(3024, 4032, 1600), { width: 1200, height: 1600 });
  assert.deepEqual(fitWithin(4000, 2000, 1600), { width: 1600, height: 800 });
});

test("fitWithin never upscales", () => {
  assert.deepEqual(fitWithin(300, 200, 1600), { width: 300, height: 200 });
});
