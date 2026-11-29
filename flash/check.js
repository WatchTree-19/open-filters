#!/usr/bin/env node
/**
 * Check a video file for flashing that can trigger seizures or migraines.
 *
 *   node flash/check.js video.mp4 [--level normal|strict|relaxed|gentle] [--json]
 *
 * Needs ffmpeg and ffprobe on the PATH. Every frame is read at 128 x 72 and
 * passed through the same detector the Eyes add-on uses. Prints each risky
 * stretch (flashing, or a sudden dark-to-bright jump) with its times.
 * Exit code: 0 nothing found, 1 something found, 2 could not read the file.
 */
"use strict";
const { spawn, execFileSync } = require("child_process");
const { FlashDetector, LEVELS, GW, GH } = require("./flash.js");

const GAP = 0.5;   // stretches closer than this are reported as one

function fps(file) {
  const out = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0",
    "-show_entries", "stream=avg_frame_rate,r_frame_rate", "-of", "csv=p=0", file], { encoding: "utf8" });
  for (const f of out.trim().split(/[\n,]/)) {
    const [a, b] = f.split("/").map(Number);
    if (a > 0 && b > 0) return a / b;
  }
  return 30;
}

function add(list, a, b) {
  const last = list[list.length - 1];
  if (last && a <= last.end + GAP) last.end = Math.max(last.end, b);
  else list.push({ start: Math.max(0, a), end: b });
}

/** Resolves { level, seconds, frames, flashing: [{start, end}], jumps: [...] }. */
function checkFile(file, level = "normal") {
  return new Promise((resolve, reject) => {
    let rate;
    try { rate = fps(file); } catch (e) { return reject(new Error(`cannot read ${file}: ${e.message}`)); }
    const det = new FlashDetector(level);
    const frame = GW * GH * 4;
    const ff = spawn("ffmpeg", ["-v", "error", "-i", file, "-an", "-vf", `scale=${GW}:${GH}:flags=area`,
      "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { stdio: ["ignore", "pipe", "pipe"] });
    const res = { level, seconds: 0, frames: 0, flashing: [], jumps: [] };
    let buf = Buffer.alloc(0), err = "";
    ff.stderr.on("data", d => { err += d; });
    ff.stdout.on("data", d => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      while (buf.length >= frame) {
        const t = res.frames / rate;
        const out = det.push(t, new Uint8ClampedArray(buf.buffer, buf.byteOffset, frame), GW, GH);
        if (out.flash) add(res.flashing, out.flash[0], t);
        if (out.jump) add(res.jumps, out.jump[0], out.jump[1]);
        res.frames++;
        buf = buf.subarray(frame);
      }
    });
    ff.on("error", e => reject(new Error(`ffmpeg not found: ${e.message}`)));
    ff.on("close", code => {
      if (code !== 0 || !res.frames) return reject(new Error(`ffmpeg could not read ${file}: ${err.trim()}`));
      res.seconds = res.frames / rate;
      resolve(res);
    });
  });
}

const clock = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

async function main(argv) {
  const args = argv.slice(2);
  const json = args.includes("--json");
  const li = args.indexOf("--level");
  const level = li >= 0 ? args[li + 1] : "normal";
  const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--level");
  if (!file || !LEVELS[level]) {
    console.error("usage: node flash/check.js video.mp4 [--level normal|strict|relaxed|gentle] [--json]");
    return 2;
  }
  let r;
  try { r = await checkFile(file, level); } catch (e) { console.error(e.message); return 2; }
  if (json) console.log(JSON.stringify(r, null, 2));
  else {
    console.log(`${file}: ${r.seconds.toFixed(1)} s, ${r.frames} frames, level ${level}`);
    if (!r.flashing.length && !r.jumps.length) console.log("No risky flashing found.");
    for (const s of r.flashing) console.log(`  flashing        ${clock(s.start)} to ${clock(s.end)}`);
    for (const s of r.jumps) console.log(`  sudden bright   ${clock(s.start)} to ${clock(s.end)}`);
  }
  return r.flashing.length || r.jumps.length ? 1 : 0;
}

module.exports = { checkFile };
if (require.main === module) main(process.argv).then(code => process.exit(code));
