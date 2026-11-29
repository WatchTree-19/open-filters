# Open filters

The open parts of **MEMA** (filters what you hear) and **Eyes** (filters what
you see). Free to use in your own player, site, game or tool, and open for
anyone to improve.

| Part | What it does | From |
|---|---|---|
| [Flashing-lights checker](flash/) | Finds stretches of a video with flashing, strobing, flickering stripes or sudden bright jumps that can trigger seizures or migraines | Eyes |
| [Caption word filter](captions/) | Reads a video's captions and says when to mute a word before it is spoken, and stars it out on screen | MEMA |
| [Word lists](lists/) | Swearing, blasphemy and more, one word or phrase a line | MEMA |
| [Translations](translations/) | MEMA's screens in Arabic, Urdu and Malay, ready for more languages | MEMA |

Everything runs on your own computer. Nothing is sent anywhere.

## Try it

Needs [Node.js](https://nodejs.org) 18 or newer, and [ffmpeg](https://ffmpeg.org)
for the video checker.

```
node flash/check.js my-video.mp4
node flash/check.js my-video.mp4 --level gentle
node captions/check.js my-video.vtt --lists swear-strong,blasphemy
```

```
my-video.mp4: 15.0 s, 450 frames, level normal
  flashing        0:05.0 to 0:08.5
```

### Flashing-lights checker

Every frame is read at 128 x 72 and measured in true light levels. It finds
flashes over the whole picture, in parts of the picture (two halves strobing
against each other), slower flashing that keeps going, red flashes, stripes
and checks that turn over, and strong still stripes. Camera pans, scrolling
and slow fades are not counted.

Four levels: `relaxed`, `normal`, `strict`, and `gentle` (about 2 flashes a
second, for migraines and light sensitivity).

```js
const { FlashDetector } = require("./flash/flash.js");
const d = new FlashDetector("normal");
const out = d.push(seconds, rgbaPixels, 128, 72);   // { flash: [from, to] | null, jump: ... }
```

In a browser, load `flash/flash.js` with a `<script>` tag and use
`FlashCheck.FlashDetector`, drawing each video frame to a 128 x 72 canvas.

This is a helpful check, not a certificate. For broadcast or games
certification, use it to find the stretches to look at, then test those with
the tool your certifier asks for.

### Caption word filter

```js
const { parseAny } = require("./captions/parse.js");
const { createFilter } = require("./captions/words.js");
const { loadLists } = require("./captions/check.js");

const f = createFilter({ words: ["the score"], lists: loadLists(["swear-strong"]) });
f.intervals(parseAny(vttText));   // [{ start, end, rule }] to mute
f.censor("oh shit, look");        // "oh ****, look"
```

Reads WebVTT, SubRip and YouTube's caption formats. Whole words only, so
"class" is never caught by "ass". "O God" counts as "oh God". A list hit is
reported by the list's name, so nothing repeats the word that was muted.

## Help us

Ideas, fixes, new words, new languages and test videos are all welcome. See
[CONTRIBUTING.md](CONTRIBUTING.md). You don't need to code to help with the
word lists or translations.

```
npm test
```

## Licence

MIT, see [LICENSE](LICENSE). Contributions are accepted under the
[contributor agreement](CLA.md), so improvements can also go into the MEMA
and Eyes apps.
