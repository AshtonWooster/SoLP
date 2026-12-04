# Contributing to SoLP

Thanks for helping. SoLP is a digital table for the LoR PMTTRPG, and it's open source under the AGPL-3.0 ([LICENSE](LICENSE)). Bug reports, ideas and code are all welcome.

## Reporting a bug or an idea

- In the app, **Report a problem** (in the footer, and on the error screen) opens a GitHub issue already filled in with the version, the page, your browser and the last few errors. Read it, add what happened, and submit. No GitHub account? Use **Copy details** and send it to the GM or the site's owner.
- Or open an issue from the [templates](https://github.com/AshtonWooster/SoLP/issues/new/choose).
- Please leave out passwords, invite codes and anything private.
- A question about the rules themselves belongs in the [ruleset's repository](https://github.com/AshtonWooster/LoR_PMTTRPG).

## Working on the code

You need Node 22 and Java 21+ (for the Firebase emulators). Then:

```sh
npm install     # also installs the Cloud Functions' packages
npm run dev     # emulators plus the site at http://localhost:5173
```

The README's **How it's built** section explains the shape of the app: the GM's browser hosts the table over WebRTC, and Firebase handles accounts, saved games and files. Game rules live in `shared/` as plain TypeScript, so they run the same in the GM's browser and in tests.

### Before you open a pull request

Run the whole suite. CI runs the same checks:

```sh
npm run typecheck    # the site and the Cloud Functions
npm run test:engine  # rules, combat and helpers (node --test)
npm run test:rules   # Firestore and Storage security rules, in the emulators
npm run test:e2e     # a GM, a phone and the board connect, in a real browser
npm run build
```

New test files run on their own: anything named `tests/*.test.ts` is in `test:engine`, and `tests/*Fn.test.ts` (Cloud Functions, run against the emulators) is in `test:rules` (`scripts/test-files.mjs`).

### Ground rules for changes

These keep SoLP free to run and safe for the games people already have.

- **Keep it near-free to host.** Avoid new database reads and writes during play, and say in your PR if a change adds any hosting cost.
- **Prefer open-source libraries and services.** Avoid anything that locks the project into one company.
- **New game settings go in Game settings, off by default,** so existing games behave the same. Every new setting gets tests.
- **Don't break saved games.** Old saves must still open; `tests/savedGames.test.ts` checks a save from every release. Avoid data migrations unless the maintainer agrees to one.
- **Show UI changes with a screenshot** in a dark theme (Library Hall is the default).
- **Security rules change with the code.** If a feature writes something new, update `firestore.rules` or `storage.rules` and add a case to `tests/rules.test.ts`.

### Style

- Comments say why, in plain words.
- Words on screen are short and friendly, in sentence case.
- Run `npm run typecheck` rather than relying on your editor.

## License of contributions

By sending a pull request you agree that your contribution is licensed under the AGPL-3.0-or-later, the same as the rest of SoLP. Content shared in the Workshop has its own license (CC BY-NC 4.0).
