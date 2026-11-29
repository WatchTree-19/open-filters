# Helping with Open filters

Thank you for helping. Every part of this repo can be improved by people who
don't code.

## Ways to help

**Word lists** (`lists/en/`). One word or phrase a line. Suggest a word that
is missing, or one that catches innocent speech too often (for example
"crack" or "pot" are left out on purpose). Open an issue or a pull request
that edits the file. Lines starting with `#` are notes.

**New languages for the word lists.** Add a folder such as `lists/ar/` with
the same file names. Say in your pull request how the words are spelled in
captions (script, common spellings).

**Translations** (`translations/`). The screens of MEMA in each language. We
will run these through Weblate so you can translate in your browser. Until
then, edit the language's `.json` file: change only the `"message"` text,
never the key names.

**Flashing videos.** Send a link to a video where the checker is wrong: a
flash it missed, or a calm stretch it marked. Say the time in the video.
Please don't attach videos you don't have the rights to share.

**Code.** Fixes and speed-ups to `flash/` and `captions/` are welcome. Run
`npm test` before you send a pull request and add a test for what you
changed.

## How to send a change

1. Open an issue first for anything big, so we can agree on it.
2. Make your change on a branch and open a pull request.
3. The first time, a bot asks you to agree to the contributor agreement
   ([CLA.md](CLA.md)) with one click. It covers all your later pull requests.

## Be kind

Be patient and polite, and assume good intent. Word lists touch on faith,
culture and identity; discuss them with care. Anything hateful is removed.
