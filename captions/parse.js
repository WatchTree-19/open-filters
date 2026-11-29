/**
 * Caption file readers (from MEMA). Each returns [{ start, dur, text }] in
 * seconds: WebVTT and SubRip (.vtt, .srt), YouTube's JSON3 and its XML
 * timedtext formats (srv1 and srv3). parseAny picks the right one.
 *
 * Works in Node and in browsers (sets CaptionParse when loaded as a script).
 * Licence: MIT (see LICENSE).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CaptionParse = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /** YouTube's XML timedtext formats (srv1 <text start dur>, srv3 <p t d>). */
  function parseTimedTextXml(xml) {
    const out = [];
    const dec = s => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
    let m;
    const srv1 = /<text\s+start="([\d.]+)"(?:\s+dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g;
    while ((m = srv1.exec(xml))) out.push({ start: +m[1], dur: +(m[2] || 2), text: dec(m[3]) });
    const srv3 = /<p\s+t="(\d+)"(?:\s+d="(\d+)")?[^>]*>([\s\S]*?)<\/p>/g;
    while ((m = srv3.exec(xml))) out.push({ start: +m[1] / 1000, dur: +(m[2] || 2000) / 1000, text: dec(m[3]) });
    return out.filter(c => c.text.trim());
  }

  /** YouTube's timedtext JSON3. */
  function parseJson3(json) {
    const out = [];
    for (const ev of json.events || []) {
      if (!ev.segs) continue;
      const text = ev.segs.map(s => s.utf8).join("");
      if (!text.trim()) continue;
      out.push({ start: (ev.tStartMs || 0) / 1000, dur: (ev.dDurationMs || 2000) / 1000, text });
    }
    return out;
  }

  /** WebVTT, and SubRip (.srt) too: same cue shape, comma before the milliseconds. */
  function parseVtt(text) {
    const out = [];
    const blocks = String(text).split(/\r?\n\r?\n/);
    const ts = t => {
      const m = t.trim().match(/(?:(\d+):)?(\d+):(\d+)[.,](\d+)/);
      if (!m) return null;
      return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000;
    };
    for (const b of blocks) {
      const line = b.split(/\r?\n/).find(l => l.includes("-->"));
      if (!line) continue;
      const [a, z] = line.split("-->");
      const s = ts(a), e = ts(z);
      if (s == null || e == null) continue;
      const body = b.split(/\r?\n/).filter(l => !l.includes("-->") && !/^\d+$/.test(l.trim())).join(" ");
      if (body.trim()) out.push({ start: s, dur: Math.max(0.3, e - s), text: body });
    }
    return out;
  }

  /** Any caption body a player downloads: JSON3, WebVTT, SubRip or XML. */
  function parseAny(body) {
    const b = String(body || "").replace(/^﻿/, "").trim();
    if (!b) return [];
    if (b[0] === "{") { try { return parseJson3(JSON.parse(b)); } catch (e) { return []; } }
    if (b.startsWith("WEBVTT") || b.includes("-->")) return parseVtt(b);
    if (b[0] === "<") return parseTimedTextXml(b);
    return [];
  }

  return { parseAny, parseVtt, parseJson3, parseTimedTextXml };
});
