# Saved games from each alpha

One file per release, made by that release's own code: a new table with its token moved and combat
started, a character with an item in its inventory, a library item and a Passive. They're written
as JSON, the way Firestore saves and loads them. `tests/savedGames.test.ts` loads each one with
today's code, so a change that would break an existing game fails a test instead.

| File | Release | Commit |
|---|---|---|
| v0.1.0-alpha.json | v0.1.0 alpha | a5200e0 |
| v0.1.1-alpha.json | v0.1.1 alpha | dbec5dd |
| v0.2.0-alpha.json | v0.2.0 alpha | a9a9b6c |
| v0.3.0-alpha.json | v0.3.0 alpha | eb85f48 |
| v0.4.0-alpha.json | v0.4.0 alpha | 822dcc9 |
| v0.5.0-alpha.json | v0.5.0 alpha | bd5d14a |

To add one for a new release, check out its commit in a worktree and run `scripts/make-save-fixture.mjs` (see the
comment at its top). Never edit these files by hand: they stand for games
people have already saved.
