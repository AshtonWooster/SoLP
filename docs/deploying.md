# Deploying SoLP, and rolling back

The steps for putting a new version live, and for undoing one that went wrong. First-time setup is in [self-hosting.md](self-hosting.md).

Use `npx firebase …` throughout. It runs the copy of the Firebase CLI installed with SoLP, so you never get "firebase: command not found".

## Before you deploy

From an up-to-date `main`:

```sh
git checkout main && git pull
npm ci                      # exactly the versions in package-lock.json, functions included
npm run typecheck
npm run test:engine
npm run test:rules          # needs Java 21+
npm run test:e2e            # optional locally; CI runs it on every pull request
```

Check that CI passed on the commit you're deploying (the green tick on GitHub). Don't deploy a red commit.

If the release has a new version number, it should already be in `package.json` and at the top of `CHANGELOG.md`. Tag it so you can get back to it:

```sh
git tag v0.6.0-beta && git push origin v0.6.0-beta
```

## Deploy

Everything at once:

```sh
npm run deploy
```

Or one part at a time, which is quicker and safer when only one part changed:

| What changed | Command |
|---|---|
| The website (`src/`, `shared/`, `public/`) | `npx firebase deploy --only hosting` |
| Cloud Functions (`functions/`, or `shared/` they use) | `npx firebase deploy --only functions` |
| One function | `npx firebase deploy --only functions:publishListing` |
| Security rules | `npx firebase deploy --only firestore:rules,storage` |
| Firestore indexes | `npx firebase deploy --only firestore:indexes` |

A change to `shared/` can touch both the site and the functions: deploy both. When rules and code change together, deploy the rules first if the new code needs them, and the code first if the old code would break under the new rules. In doubt, deploy everything.

Hosting builds the site itself before it uploads (`npm run build`), and Functions builds `functions/` (the `predeploy` lines in `firebase.json`).

## After you deploy

1. Open the site in a private window and check the footer shows the new version and build.
2. Log in, open a game, open **Run the game**, and connect a phone. That's the path players use most.
3. Watch **Functions > Logs** in the Firebase console for a few minutes for new errors.
4. Check **Report a problem** issues on GitHub over the next day.

People with the site open get the new version when they reload. The site's code files are cached for good, but each deploy gives them new names, so nobody is stuck on old code.

## Rolling back

Rolling back doesn't change saved games: they stay in Firestore. An older version just won't show anything that only the newer one knows about, and it comes back when you deploy forward again.

### The website

Firebase console > **Hosting** > **Release history**: find the last good release, open its menu (⋮) and pick **Roll back**. It takes effect in seconds. No build is needed.

### Cloud Functions

Functions have no rollback button. Deploy the last good version again:

```sh
git checkout v0.5.0-alpha        # or the last good commit
npm ci
npx firebase deploy --only functions
git checkout main
```

### Security rules

Firebase console > **Firestore Database > Rules** (and **Storage > Rules**) keeps every published version. Pick the last good one and publish it. Or redeploy from the last good commit with `npx firebase deploy --only firestore:rules,storage`.

### Then fix forward

Revert the bad change on `main` with `git revert <commit>` (not a force-push), let CI pass, and deploy again. That way `main` matches what's live.

## Secrets

The TURN relay's secrets live in Secret Manager, not in the code:

```sh
npx firebase functions:secrets:set CLOUDFLARE_TURN_KEY_ID
npx firebase functions:secrets:set CLOUDFLARE_TURN_KEY_TOKEN
npx firebase deploy --only functions:turnServers    # picks up the new values
```

## Admins

`npm run admin -- add <email>`, `remove <email>` or `list`. It needs `gcloud auth application-default login` once. It sets the admin flag on the account and the Admin badge on their Workshop name and listings.
