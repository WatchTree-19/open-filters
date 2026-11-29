# Translations

`mema/<language>.json` holds every line of text in MEMA's browser add-on, in
the browser's own message format (WebExtension JSON). English (`en`) is the
source; Arabic (`ar`), Urdu (`ur`) and Malay (`ms`) are done.

To add or fix a language, change only the `"message"` text, never the key
names, and keep words like MEMA, Windows and Alt+Shift+U as they are. Keep
lines short: most appear on small buttons and cards.

These files are set up for Weblate (file format "WebExtension JSON", source
`translations/mema/en.json`), so translators can work in the browser.
