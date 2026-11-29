"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { parseAny, parseJson3, parseTimedTextXml } = require("../captions/parse.js");
const { createFilter } = require("../captions/words.js");
const { loadLists, available } = require("../captions/check.js");

const media = f => path.join(__dirname, "media", f);

test("reads WebVTT, SubRip, JSON3 and XML", () => {
  const vtt = parseAny(fs.readFileSync(media("sample.vtt"), "utf8"));
  assert.strictEqual(vtt.length, 4);
  assert.deepStrictEqual([vtt[1].start, vtt[1].dur], [5, 1.5]);
  const srt = parseAny(fs.readFileSync(media("sample.srt"), "utf8"));
  assert.deepStrictEqual(srt.map(c => c.start), [1, 4]);
  const j = parseJson3({ events: [{ tStartMs: 2500, dDurationMs: 1000, segs: [{ utf8: "hello " }, { utf8: "there" }] }] });
  assert.deepStrictEqual(j, [{ start: 2.5, dur: 1, text: "hello there" }]);
  const x = parseTimedTextXml('<transcript><text start="1.5" dur="2">it&#39;s fine</text></transcript>');
  assert.deepStrictEqual(x, [{ start: 1.5, dur: 2, text: "it's fine" }]);
});

test("list words are found, reported by list name, and starred", () => {
  const f = createFilter({ lists: loadLists(["swear-strong", "blasphemy"]) });
  assert.strictEqual(f.hits("What the fuck is that?"), "#swear-strong");
  assert.strictEqual(f.hits("O God, not again."), "#blasphemy");      // "O God" is "oh God"
  assert.strictEqual(f.hits("Good evening"), null);
  assert.strictEqual(f.hits("a classic pass"), null);                 // whole words only
  assert.strictEqual(f.censor("What the fuck is that?"), "**** *** **** is that?");
  assert.strictEqual(f.censor("oh shit, look"), "oh ****, look");
});

test("your own words, curly apostrophes, and merged mute times", () => {
  const f = createFilter({ words: ["don't tell me the score", "welcome"], lists: loadLists(["swear-strong"]) });
  const cues = parseAny(fs.readFileSync(media("sample.vtt"), "utf8"));
  const iv = f.intervals(cues);
  assert.deepStrictEqual(iv.map(i => i.rule), ["welcome", "#swear-strong", "don't tell me the score"]);
  assert.deepStrictEqual([iv[1].start, iv[1].end], [4.6, 7.1]);
  assert.strictEqual(f.censorLists("welcome, you shit"), "welcome, you ****");
  const g = createFilter({ words: ["a", "b"] });
  assert.strictEqual(g.intervals([{ start: 1, dur: 1, text: "a" }, { start: 2.5, dur: 1, text: "b" }]).length, 1);
});

test("every list file loads and has no blank or repeated entries", () => {
  for (const n of available()) {
    const ws = loadLists([n])[n];
    assert.ok(ws.length > 5, n);
    assert.strictEqual(new Set(ws).size, ws.length, `${n} has repeats`);
  }
});

test("command line check", () => {
  let out;
  try { execFileSync("node", ["captions/check.js", media("sample.vtt"), "--lists", "swear-strong,blasphemy"], { encoding: "utf8" }); }
  catch (e) { out = e.stdout; assert.strictEqual(e.status, 1); }
  assert.match(out, /4 caption lines, 2 to mute/);
  assert.match(out, /\*\*\*\* \*\*\* \*\*\*\* is that\?/);
});
