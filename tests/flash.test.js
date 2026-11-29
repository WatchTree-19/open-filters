"use strict";
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { FlashDetector, GW, GH } = require("../flash/flash.js");
const { checkFile } = require("../flash/check.js");

const frame = v => new Uint8ClampedArray(GW * GH * 4).fill(v).map((x, i) => (i % 4 === 3 ? 255 : x));

function run(level, seconds, valueAt) {
  const d = new FlashDetector(level);
  let found = null;
  for (let i = 0; i < seconds * 30; i++) {
    const t = i / 30, out = d.push(t, frame(valueAt(i, t)), GW, GH);
    if (out.flash && found === null) found = t;
  }
  return found;
}

test("a 10 a second black and white strobe is found within a second", () => {
  const t = run("normal", 3, i => (Math.floor(i / 3) % 2 ? 255 : 0));
  assert.ok(t !== null && t <= 1.0, String(t));
});

test("a slow fade and a still picture are not flashes", () => {
  assert.strictEqual(run("normal", 4, (i, t) => Math.round(255 * t / 4)), null);
  assert.strictEqual(run("strict", 4, () => 128), null);
});

test("Extra gentle catches a slower flicker that normal lets through", () => {
  const slow = i => (Math.floor(i / 6) % 2 ? 200 : 40);   // 2.5 flashes a second
  assert.strictEqual(run("relaxed", 3, slow), null);
  assert.ok(run("gentle", 3, slow) !== null);
});

test("video file: strobe at 5 to 8 s found, calm video clear", async () => {
  const r = await checkFile(path.join(__dirname, "media", "flash.webm"));
  assert.strictEqual(r.frames, 450);
  assert.strictEqual(r.flashing.length, 1);
  assert.ok(Math.abs(r.flashing[0].start - 5) < 0.3 && Math.abs(r.flashing[0].end - 8) < 1, JSON.stringify(r.flashing));
  const calm = await checkFile(path.join(__dirname, "media", "calm.webm"));
  assert.deepStrictEqual([calm.flashing, calm.jumps], [[], []]);
});
