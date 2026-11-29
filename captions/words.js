/**
 * Caption word filter (from MEMA).
 *
 * Captions are a transcript of the future: everything after the playhead is
 * known before it is heard. So a player can mute a word, or a whole line,
 * before it is spoken, with no speech recognition at all.
 *
 *   const f = createFilter({ words: ["spoiler"], lists: { "swear-strong": [...] } });
 *   f.hits("what the f***")      -> "#swear-strong", "spoiler" or null
 *   f.censor("oh shit")          -> "oh ****"
 *   f.intervals(cues)            -> [{ start, end, rule }] to silence
 *
 * Matching is case-insensitive and whole-word; "O God" counts as "oh God";
 * curly apostrophes count as straight ones. A list hit is reported by its
 * list name, never the word, so nothing has to repeat what was silenced.
 *
 * Works in Node and in browsers (sets CaptionWords when loaded as a script).
 * Licence: MIT (see LICENSE).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CaptionWords = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const MARGIN_BEFORE = 0.4;   // start muting slightly before the line
  const MARGIN_AFTER = 0.6;    // and hold a moment after it

  const norm = s => (s || "").replace(/[‘’ʼ]/g, "'").toLowerCase()
    .replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // captions write the exclamation both ways: "O God" is "oh God"
  const ohs = t => t.replace(/(^| )o(?= )/g, "$1oh");
  const tok = w => (w === "oh" ? "oh?" : esc(w));
  const loose = w => w.split(" ").map(tok).join("[^a-z0-9']+");

  /**
   * words: the listener's own words or phrases.
   * lists: { name: [word or phrase, ...] } for the lists switched on.
   */
  function createFilter({ words = [], lists = {} } = {}) {
    const rules = words.map(String).filter(w => norm(w));
    const listCat = new Map();
    for (const [name, ws] of Object.entries(lists)) {
      for (const w of ws || []) { const n = norm(w); if (n && !listCat.has(n)) listCat.set(n, name); }
    }
    const keys = [...listCat.keys()].sort((a, b) => b.length - a.length);
    const listRe = keys.length ? new RegExp(`(?:^|[^a-z0-9'])(${keys.map(esc).join("|")})(?=$|[^a-z0-9'])`) : null;
    const all = rules.map(norm).concat(keys).sort((a, b) => b.length - a.length).map(loose);
    const censorRe = all.length ? new RegExp(`(?<![a-z0-9'])(?:${all.join("|")})(?![a-z0-9'])`, "gi") : null;
    const listOnlyRe = keys.length ? new RegExp(`(?<![a-z0-9'])(?:${keys.map(loose).join("|")})(?![a-z0-9'])`, "gi") : null;

    /** The rule a line of text breaks: the listener's own word, "#list", or null. */
    function hits(text) {
      const t = ohs(norm(text));
      if (!t) return null;
      for (const r of rules) {
        const needle = norm(r);
        if (needle.includes(" ") ? t.includes(needle) : new RegExp(`\\b${esc(needle)}\\b`).test(t)) return r;
      }
      if (listRe) {
        const m = listRe.exec(t);
        if (m) return "#" + listCat.get(m[1]);
      }
      return null;
    }

    const star = (re, text) => {
      if (!re || !text) return text;
      const t = String(text).replace(/[‘’ʼ]/g, "'");
      re.lastIndex = 0;
      if (!re.test(t)) return text;
      re.lastIndex = 0;
      return t.replace(re, m => m.replace(/[^\s]/g, "*"));
    };

    /** Matched words replaced by asterisks, for subtitles on screen. */
    const censor = text => star(censorRe, text);
    /** Only list words starred (the listener's own words stay readable). */
    const censorLists = text => star(listOnlyRe, text);

    /** Stretches (seconds) to silence, merged so a player does not chatter. */
    function intervals(cues) {
      const out = [];
      for (const c of cues) {
        const rule = hits(c.text);
        if (rule) out.push({ start: Math.max(0, c.start - MARGIN_BEFORE), end: c.start + c.dur + MARGIN_AFTER, rule });
      }
      out.sort((a, b) => a.start - b.start);
      const merged = [];
      for (const iv of out) {
        const last = merged[merged.length - 1];
        if (last && iv.start <= last.end) last.end = Math.max(last.end, iv.end);
        else merged.push({ ...iv });
      }
      return merged;
    }

    return { hits, censor, censorLists, intervals };
  }

  return { createFilter, MARGIN_BEFORE, MARGIN_AFTER };
});
