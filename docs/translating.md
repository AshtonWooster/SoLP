# Translating SoLP

SoLP's words live in language files, so anyone can translate it. The files ship with the site
(no server, no hosting cost), and a language is only downloaded when someone picks it.

What's translatable today: the player's phone (Play), the shared board, the spectator view and
stream overlay, and the ruler and replay on them. The GM screen, character sheet and other screens
move over in later updates. Names that come from the rules engine (effects, log lines, Panic types,
Stats) stay in English for now.

## How it works

- `src/i18n/en.ts` is the source: every key and its English text, grouped by screen.
- `src/i18n/locales/<code>.json` is one language, e.g. `locales/de.json` for German. It holds any
  of English's keys. A key it leaves out shows in English, so a partial translation is fine.
- Screens call `t("play.yourTurn")` (through `useT()` in components).
- `{name}` in a text is a value filled in when it's shown. Keep each `{…}` as it is; you can move it.
- Keys ending in `_one` / `_other` are plural forms of one text. Languages with more forms add
  them by their [plural rule names](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html)
  (`_few`, `_many`, …); a missing form uses `_other`.

## Adding a language

1. Copy the keys you want from `src/i18n/en.ts` into `src/i18n/locales/<code>.json` (a plain
   `{ "key": "text" }` object; `<code>` is the two-letter language code, like `es` or `pt`).
2. Translate the text. Leave keys and `{…}` values alone.
3. Run `npm run test:engine`. The `i18n` test checks every key is one English has and every `{…}`
   is a value English gives.
4. Open a pull request. The language appears in Account settings → Preferences → Language,
   named in its own language, and is picked automatically for browsers set to it.

## Moving more text over

Add the key and English text to `en.ts` under the screen's group, then replace the string with
`t("group.key")`. The `i18n` test fails if a key used in `src/` is missing from `en.ts`.
