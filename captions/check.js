#!/usr/bin/env node
/**
 * Show what would be muted in a caption file.
 *
 *   node captions/check.js subs.vtt [--lists swear-strong,blasphemy] [--words "spoiler,score"] [--json]
 *
 * Reads .vtt, .srt, YouTube JSON3 or XML captions. Lists come from
 * lists/en/<name>.txt (default: swear-strong). Prints each stretch that
 * would be silenced and the line with the words starred.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { parseAny } = require("./parse.js");
const { createFilter } = require("./words.js");

const LISTS = path.join(__dirname, "..", "lists", "en");

/** { name: [words] } from lists/en/<name>.txt (one word or phrase a line, # for notes). */
function loadLists(names) {
  const out = {};
  for (const n of names) {
    const file = path.join(LISTS, `${n}.txt`);
    out[n] = fs.readFileSync(file, "utf8").split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith("#"));
  }
  return out;
}
const available = () => fs.readdirSync(LISTS).filter(f => f.endsWith(".txt")).map(f => f.slice(0, -4)).sort();

const clock = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

function main(argv) {
  const args = argv.slice(2);
  const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const file = args.find((a, i) => !a.startsWith("--") && !["--lists", "--words"].includes(args[i - 1]));
  const names = (opt("--lists") || "swear-strong").split(",").map(s => s.trim()).filter(Boolean);
  const bad = names.filter(n => !available().includes(n));
  if (!file || bad.length) {
    if (bad.length) console.error(`unknown list: ${bad.join(", ")} (have: ${available().join(", ")})`);
    console.error("usage: node captions/check.js subs.vtt [--lists swear-strong,blasphemy] [--words \"a,b\"] [--json]");
    return 2;
  }
  const words = (opt("--words") || "").split(",").map(s => s.trim()).filter(Boolean);
  const cues = parseAny(fs.readFileSync(file, "utf8"));
  const f = createFilter({ words, lists: loadLists(names) });
  const ivs = f.intervals(cues);
  if (args.includes("--json")) {
    console.log(JSON.stringify({ cues: cues.length, muted: ivs }, null, 2));
  } else {
    console.log(`${file}: ${cues.length} caption lines, ${ivs.length} to mute`);
    for (const iv of ivs) {
      const said = cues.filter(c => c.start + c.dur > iv.start && c.start < iv.end).map(c => f.censor(c.text)).join(" / ");
      console.log(`  ${clock(iv.start)} to ${clock(iv.end)}  ${iv.rule.padEnd(14)} ${said}`);
    }
  }
  return ivs.length ? 1 : 0;
}

module.exports = { loadLists, available };
if (require.main === module) process.exit(main(process.argv));
